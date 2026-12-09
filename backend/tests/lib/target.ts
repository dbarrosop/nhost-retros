import { createHash, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import pg from "pg";
import { parse, stringify } from "smol-toml";
import { parse as yaml, stringify as yamlStringify } from "yaml";
import { assert, command, commandAsync, repo } from "./process.ts";

export const state = join(repo, ".local-test");
const suffix = createHash("sha256").update(repo).digest("hex").slice(0, 8);
export const definition = {
  version: 1,
  disposable: true,
  repository: repo,
  project: `retro-test-${suffix}`,
  subdomain: `retrotest${suffix}`,
  state,
  httpPort: 18080,
  postgresPort: 55432,
  database: "local",
};
export type Target = typeof definition & {
  databaseId: string;
  endpoints: ReturnType<typeof endpoints>;
};

export function endpoints(subdomain: string, port: number) {
  const base = (service: string) => `http://${subdomain}.${service}.local.nhost.run:${port}`;
  return {
    auth: `${base("auth")}/v1`,
    hasura: `${base("hasura")}/v1/graphql`,
    graphql: `${base("graphql")}/v1`,
    metadata: `${base("hasura")}/v1/metadata`,
    mail: base("mailhog"),
  };
}

export function validateTarget(value: unknown): Target {
  assert(value && typeof value === "object", "Disposable target marker missing or invalid");
  const target = value as Target;
  for (const [key, expected] of Object.entries(definition)) {
    assert(target[key as keyof Target] === expected, `Refused mismatched target: ${key}`);
  }
  assert(/^[0-9a-f-]{36}$/.test(target.databaseId), "Invalid target database identity");
  assert(
    JSON.stringify(target.endpoints) ===
      JSON.stringify(endpoints(target.subdomain, target.httpPort)),
    "Refused remote or mismatched endpoint",
  );
  return target;
}

export function loadTarget(markerPath = join(state, "target.json")): Target {
  assert(existsSync(markerPath), "No registered disposable target; run pnpm test:target provision");
  assert(realpathSync(state) === state, "Refused symlinked target state");
  assert(
    (statSync(state).mode & 0o077) === 0,
    "Disposable state must be permission-restricted (0700)",
  );
  try {
    return validateTarget(JSON.parse(readFileSync(markerPath, "utf8")));
  } catch {
    throw new Error("Refused invalid/mismatched disposable target marker");
  }
}

export function validateDockerHost(contextHost: unknown, environmentHost?: string) {
  for (const host of [contextHost, environmentHost].filter((value) => value !== undefined)) {
    assert(
      typeof host === "string" && host.startsWith("unix:///"),
      "Refused non-local Docker daemon",
    );
  }
  assert(typeof contextHost === "string", "Missing Docker context endpoint");
}

export function localDocker() {
  const context = JSON.parse(command("docker", ["context", "inspect"]));
  validateDockerHost(context[0]?.Endpoints?.docker?.Host, process.env.DOCKER_HOST);
  assert(
    !process.env.DOCKER_CONTEXT || process.env.DOCKER_CONTEXT === context[0]?.Name,
    "Docker context mismatch",
  );
}

type Container = {
  Id: string;
  Image: string;
  Config: { Labels: Record<string, string>; Env: string[] };
  State: { Running: boolean; Health?: { Status: string } };
  HostConfig: { PortBindings: Record<string, { HostPort: string; HostIp: string }[] | null> };
  NetworkSettings: { Ports: Record<string, { HostPort: string; HostIp: string }[] | null> };
  Mounts: { Source: string; Destination: string; Type: string; Name?: string }[];
};

export function container(target: Target, service: string, running = true): Container {
  validateTarget(target);
  localDocker();
  const ids = command("docker", [
    "ps",
    "-aq",
    "--filter",
    `label=com.docker.compose.project=${target.project}`,
    "--filter",
    `label=com.docker.compose.service=${service}`,
  ])
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  assert(ids.length === 1, `Required disposable ${service} service is missing/ambiguous`);
  const data: Container = JSON.parse(command("docker", ["inspect", ids[0]]))[0];
  const labels = data.Config.Labels;
  assert(labels["com.docker.compose.project"] === target.project, "Docker project mismatch");
  assert(
    labels["com.docker.compose.project.config_files"] ===
      join(state, "runtime", "docker-compose.yaml"),
    "Unregistered compose file",
  );
  if (running) assert(data.State.Running, `Required disposable ${service} service is stopped`);
  return data;
}

export function secrets(): Record<string, string> {
  const path = join(state, "project", ".secrets");
  assert((statSync(path).mode & 0o077) === 0, "Test credentials must have mode 0600");
  return parse(readFileSync(path, "utf8")) as Record<string, string>;
}

export function compose(target: Target, args: string[]) {
  validateTarget(target);
  localDocker();
  return commandAsync(
    "docker",
    [
      "compose",
      "--project-name",
      target.project,
      "--file",
      join(state, "runtime", "docker-compose.yaml"),
      ...args,
    ],
    { timeoutMs: 240_000 },
  );
}

export function psql(target: Target, sql: string, database = target.database) {
  const db = container(target, "postgres");
  return command(
    "docker",
    [
      "exec",
      "-i",
      db.Id,
      "psql",
      "-X",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      database,
      "-At",
    ],
    sql,
  );
}

export async function connect(target: Target, database = target.database) {
  validateTarget(target);
  assert(
    database === target.database || /^retro_scratch_[a-f0-9]{20}$/.test(database),
    "Refused unregistered database name",
  );
  const client = new pg.Client({
    host: "127.0.0.1",
    port: target.postgresPort,
    user: "postgres",
    password: "postgres",
    database,
    connectionTimeoutMillis: 5_000,
  });
  try {
    await client.connect();
    return client;
  } catch {
    await client.end();
    throw new Error("Disposable Postgres connection failed");
  }
}

async function guardDatabase(target: Target) {
  const postgres = container(target, "postgres");
  assert(
    postgres.NetworkSettings.Ports["5432/tcp"]?.[0]?.HostPort === `${target.postgresPort}`,
    "Postgres port mismatch",
  );
  assert(
    postgres.NetworkSettings.Ports["5432/tcp"]?.every((port) => port.HostIp === "127.0.0.1"),
    "Disposable database must bind only to loopback",
  );
  assert(
    postgres.Mounts.some((m) => m.Type === "volume" && m.Name?.startsWith(`${target.project}_`)),
    "Unregistered database volume",
  );
  const identity = psql(target, "SELECT id FROM retro_test_guard.identity;").trim();
  assert(
    identity === target.databaseId,
    "Database identity mismatch; refusing destructive operation",
  );
  const client = await connect(target);
  try {
    const result = await client.query("SELECT id FROM retro_test_guard.identity");
    assert(
      result.rows.length === 1 && result.rows[0].id === target.databaseId,
      "Network database identity mismatch",
    );
  } finally {
    await client.end();
  }
}

export async function guard(markerPath?: string): Promise<Target> {
  const target = loadTarget(markerPath);
  await guardDatabase(target);
  const traefik = container(target, "traefik");
  assert(
    traefik.NetworkSettings.Ports[`${target.httpPort}/tcp`]?.[0]?.HostPort === `${target.httpPort}`,
    "HTTP port mismatch",
  );
  assert(
    traefik.NetworkSettings.Ports[`${target.httpPort}/tcp`]?.every(
      (port) => port.HostIp === "127.0.0.1",
    ),
    "Disposable HTTP must bind only to loopback",
  );
  return target;
}

export async function freePort(port: number) {
  await new Promise<void>((resolve, reject) => {
    const server = createServer();
    server.once("error", () => reject(new Error(`Required local port ${port} is occupied`)));
    server.listen({ host: "::", port, ipv6Only: false }, () => server.close(() => resolve()));
  });
}

export async function locked(action: () => Promise<void>) {
  assert(existsSync(state), "Provision the disposable test target first");
  const path = join(state, "run.lock");
  try {
    writeFileSync(path, `${process.pid}\n`, { flag: "wx", mode: 0o600 });
  } catch {
    throw new Error(
      "Another test runner owns .local-test/run.lock; do not run Auth groups concurrently",
    );
  }
  try {
    await action();
  } finally {
    rmSync(path);
  }
}

function syncConfig() {
  const destination = join(state, "project", "nhost");
  // Copy the checked-in project, never generate default config or copy developer data/secrets.
  // Keep bind-mounted directory inodes alive when resuming a running stack.
  cpSync(join(repo, "backend", "nhost"), destination, { recursive: true });

  const run = parse(readFileSync(join(repo, "backend", "run-ai.toml"), "utf8")) as {
    environment: { name: string; value: string }[];
    ports: { publish?: boolean }[];
  };
  // Only the registered Postgres and HTTP ports may be published. Keep test AI
  // on the Compose network with no usable upstream gateway or credentials.
  for (const port of run.ports) port.publish = false;
  const postgres = run.environment.find(({ name }) => name === "POSTGRES_CONNECTION");
  if (postgres) {
    postgres.value = `postgres://postgres:postgres@postgres-service:5432/${definition.database}?sslmode=disable`;
  }
  const providers = run.environment.find(({ name }) => name === "AGENT_PROVIDERS");
  assert(providers, "Run AI provider configuration is missing");
  providers.value = JSON.stringify([
    {
      name: "nhost",
      type: "openai_chat_completions",
      configuration: { base_url: "http://127.0.0.1:9/v1" },
    },
  ]);
  writeFileSync(join(state, "project", "run-ai.toml"), stringify(run), { mode: 0o600 });

  // Bootstrap Auth and AI without app SQL or permissions, so the baseline
  // never includes app tables, agents, or role grants.
  rmSync(join(destination, "migrations"), { recursive: true, force: true });
  rmSync(join(destination, "seeds"), { recursive: true, force: true });
  const tables = join(destination, "metadata/databases/default/tables");
  const includes = yaml(readFileSync(join(tables, "tables.yaml"), "utf8")) as string[];
  const baseline = includes.filter((item) => {
    const file = item.replace("!include ", "");
    assert(/^[a-z0-9_]+\.yaml$/.test(file), "Unexpected bootstrap metadata include");
    const data = yaml(readFileSync(join(tables, file), "utf8"));
    return ["auth", "storage"].includes(data.table.schema);
  });
  writeFileSync(join(tables, "tables.yaml"), yamlStringify(baseline));
}

async function prepare(target: Target) {
  const { captureBaseline, applyMigrations } = await import("./migrations.ts");
  const { synchronizeMetadata } = await import("./api.ts");
  await captureBaseline(target);
  await applyMigrations(target);
  await synchronizeMetadata(target);
}

export async function provision() {
  localDocker();
  assert(
    command("nhost", ["up", "--help"]).includes("--run-service-healthcheck"),
    "This runner requires an Nhost CLI with --run-service-healthcheck support",
  );
  if (existsSync(join(state, "target.json"))) {
    const target = loadTarget();
    await locked(async () => {
      // Repair only registration/label-proven resources, BEFORE starting a stopped
      // Postgres. A previous interrupted CLI may have rewritten the file/bindings.
      await repairRuntime(target);
      await guard();
      syncConfig();
      await start(target);
      await guard();
      await prepare(target);
    });
    return;
  }
  assert(
    !existsSync(state),
    "Unregistered .local-test exists; preserve/inspect it before provisioning",
  );
  assert(
    !command("docker", [
      "ps",
      "-aq",
      "--filter",
      `label=com.docker.compose.project=${definition.project}`,
    ]).trim(),
    "Disposable project name already exists without registration",
  );
  await freePort(definition.httpPort);
  await freePort(definition.postgresPort);
  mkdirSync(join(state, "project"), { recursive: true, mode: 0o700 });
  chmodSync(state, 0o700);
  const target: Target = {
    ...definition,
    databaseId: randomUUID(),
    endpoints: endpoints(definition.subdomain, definition.httpPort),
  };
  await locked(async () => {
    writeFileSync(join(state, "provisioning.json"), JSON.stringify(target), { mode: 0o600 });
    const keys = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    const random = () => randomBytes(32).toString("hex");
    const values = {
      GRAFANA_ADMIN_PASSWORD: random(),
      HASURA_GRAPHQL_ADMIN_SECRET: random(),
      NHOST_JWT_KID: randomUUID(),
      NHOST_JWT_PRIVATE_KEY: keys.privateKey,
      NHOST_JWT_PUBLIC_KEY: keys.publicKey,
      NHOST_WEBHOOK_SECRET: random(),
    };
    writeFileSync(join(state, "project", ".secrets"), stringify(values), { mode: 0o600 });
    syncConfig();
    await start(target);
    // Only this new, reserved project is registerable; no developer-stack opt-in/inference.
    psql(
      target,
      `CREATE SCHEMA retro_test_guard; CREATE TABLE retro_test_guard.identity(id uuid PRIMARY KEY); INSERT INTO retro_test_guard.identity VALUES ('${target.databaseId}');`,
    );
    writeFileSync(join(state, "target.json"), JSON.stringify(target, null, 2), { mode: 0o600 });
    rmSync(join(state, "provisioning.json"));
    await guard();
    await prepare(target);
  });
}

type RuntimeConfig = {
  name?: string;
  services: Record<
    string,
    {
      container_name?: string;
      ports?: { target: number; published: string; host_ip?: string; protocol?: string }[];
      volumes?: { type: string; source: string; target: string }[];
    }
  >;
  volumes: Record<string, { name?: string; external?: boolean }>;
};

// Validate the entire generated port map before changing anything. Only the two
// reserved services may publish; never turn an arbitrary compose file into a target.
export function loopbackRuntime(config: RuntimeConfig, target: Target, databaseVolume: string) {
  validateTarget(target);
  assert(!config.name || config.name === target.project, "Runtime project mismatch");
  assert(config.services?.postgres && config.services?.traefik, "Incomplete runtime services");
  for (const [name, service] of Object.entries(config.services)) {
    assert(!service.container_name, "Unregistered runtime container name");
    const expected =
      name === "postgres"
        ? [5432, target.postgresPort]
        : name === "traefik"
          ? [target.httpPort, target.httpPort]
          : undefined;
    const ports = service.ports ?? [];
    assert(Array.isArray(ports) && ports.length === (expected ? 1 : 0), "Unexpected runtime ports");
    for (const port of ports) {
      assert(
        expected &&
          port.target === expected[0] &&
          `${port.published}` === `${expected[1]}` &&
          (!port.protocol || port.protocol === "tcp"),
        "Runtime port mismatch",
      );
    }
  }
  const mounts = config.services.postgres.volumes ?? [];
  const data = mounts.filter((mount) => mount.target === "/var/lib/postgresql/data/pgdata");
  assert(data.length === 1 && data[0].type === "volume", "Unregistered runtime database mount");
  const volume = config.volumes?.[data[0].source];
  assert(
    volume &&
      !volume.external &&
      (volume.name ?? `${target.project}_${data[0].source}`) === databaseVolume &&
      databaseVolume.startsWith(`${target.project}_`),
    "Runtime database volume mismatch",
  );
  for (const service of Object.values(config.services))
    for (const port of service.ports ?? []) port.host_ip = "127.0.0.1";
  return config;
}

export async function repairRuntime(target: Target) {
  validateTarget(target);
  const registered = existsSync(join(state, "target.json"));
  const reservation = registered
    ? loadTarget()
    : validateTarget(JSON.parse(readFileSync(join(state, "provisioning.json"), "utf8")));
  assert(reservation.databaseId === target.databaseId, "Runtime registration identity mismatch");
  // container() checks local transport and exact project/config-file labels even
  // when a stopped/partially provisioned resource cannot pass the strict guard.
  const postgres = container(target, "postgres", false);
  const traefik = container(target, "traefik", false);
  for (const [service, port, published] of [
    [postgres, 5432, target.postgresPort],
    [traefik, target.httpPort, target.httpPort],
  ] as const) {
    const bindings = service.HostConfig.PortBindings;
    assert(
      Object.keys(bindings).length === 1 &&
        bindings[`${port}/tcp`]?.length &&
        bindings[`${port}/tcp`]?.every(
          (binding) =>
            binding.HostPort === `${published}` &&
            ["127.0.0.1", "0.0.0.0", "::", ""].includes(binding.HostIp),
        ),
      "Unregistered runtime port binding",
    );
  }
  const data = postgres.Mounts.filter(
    (mount) => mount.Type === "volume" && mount.Destination === "/var/lib/postgresql/data/pgdata",
  );
  assert(
    data.length === 1 && data[0].Name?.startsWith(`${target.project}_`),
    "Unregistered database volume",
  );
  // A running DB must prove identity BEFORE file writes or container recreation.
  // A stopped, label/volume-proven DB is started with corrected bindings first,
  // exactly as the old resume path did, then passes the unchanged strict guard.
  if (registered && postgres.State.Running)
    assert(
      psql(target, "SELECT id FROM retro_test_guard.identity;").trim() === target.databaseId,
      "Database identity mismatch; refusing runtime recovery",
    );
  const path = join(state, "runtime/docker-compose.yaml");
  assert(realpathSync(path) === path, "Refused symlinked runtime compose file");
  const before = readFileSync(path, "utf8");
  let config: RuntimeConfig;
  try {
    config = yaml(before) as RuntimeConfig;
    assert(config && typeof config === "object", "Invalid runtime config");
  } catch {
    throw new Error("Invalid reserved runtime compose file; diagnostics withheld");
  }
  const corrected = yamlStringify(loopbackRuntime(config, target, data[0].Name as string));
  if (corrected !== before) writeFileSync(path, corrected, { mode: 0o600 });
  // Only these two proven services are reconciled on failure/resume, never the
  // developer project or arbitrary resources from a process-name lookup.
  await compose(target, [
    "up",
    "--detach",
    "--no-deps",
    "--wait",
    "--wait-timeout",
    "60",
    "postgres",
    "traefik",
  ]);
  if (registered) await guard();
}

async function start(target: Target) {
  try {
    await commandAsync(
      "nhost",
      [
        "--root-folder",
        join(state, "project"),
        "--nhost-folder",
        join(state, "project", "nhost"),
        "--dot-nhost-folder",
        join(state, "runtime"),
        "--project-name",
        definition.project,
        "--local-subdomain",
        definition.subdomain,
        "--branch",
        "disposable",
        "up",
        "--disable-tls",
        "--http-port",
        `${definition.httpPort}`,
        "--postgres-port",
        `${definition.postgresPort}`,
        "--run-service",
        join(state, "project", "run-ai.toml"),
        "--run-service-healthcheck",
        '{"ai":["ai","healthcheck"]}',
      ],
      { timeoutMs: 300_000 },
    );
  } finally {
    // Also runs on timeout/SIGINT/SIGTERM, after all owned CLI descendants exit.
    // The CLI writes its own bindings; restore the disposable loopback map.
    await repairRuntime(target);
  }
  await compose(target, ["up", "--detach", "--wait", "--wait-timeout", "120"]);
}
