import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  type RouterHistory,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { AccountMenu } from "./features/auth/AccountMenu";
import { AuthPage } from "./features/auth/AuthPage";
import { Workspace } from "./features/auth/Workspace";
import { WorkspaceViewMenu } from "./features/auth/WorkspaceViewMenu";
import { OAuth2LoginPage } from "./features/oauth2/OAuth2LoginPage";
import { useAuth } from "./lib/auth";
import { rememberView, useView, type View } from "./lib/view";
import { Welcome } from "./Welcome";

function Layout() {
  const { session } = useAuth();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const facilitator = !!session?.user?.roles.includes("facilitator");
  // Facilitator and participant list pages set the view; shared pages keep the last one.
  const routeView: View | null =
    pathname === "/facilitate" || pathname.startsWith("/facilitate/")
      ? "facilitator"
      : pathname === "/workspace"
        ? "participant"
        : null;
  const view = useView();
  useEffect(() => {
    if (routeView) rememberView(routeView);
  }, [routeView]);
  const facilitating = facilitator && (routeView ?? view) === "facilitator";
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className={`site-header${session ? " workspace-header" : ""}`}>
        <Link
          className="brand"
          to={session ? (facilitating ? "/facilitate" : "/workspace") : "/"}
          aria-label={session ? "All retrospectives" : "Retro home"}
        >
          <svg className="brand-mark" viewBox="0 0 40 40" aria-hidden="true">
            <rect width="40" height="40" rx="12" fill="currentColor" />
            <path
              d="M12 12h16v12l-4 4H12zM24 28v-4h4M16 17h8M16 21h5"
              fill="none"
              stroke="hsl(var(--primary-foreground))"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>
            retro<span className="brand-dot">.</span>
          </span>
        </Link>
        {session ? (
          <>
            <nav aria-label="Main navigation">
              <WorkspaceViewMenu
                key={session.user?.id}
                facilitating={facilitating}
                canSwitch={facilitator}
                // Pages both views share (a retro's board) switch in place.
                inPlace={routeView === null}
              />
            </nav>
            <AccountMenu key={session.user?.id} />
          </>
        ) : (
          <>
            <span className="header-caption">A space for the Nhost team</span>
            <nav aria-label="Main navigation">
              <Link className="quiet-link" to="/" hash="how-it-works">
                The approach <span aria-hidden="true">↗</span>
              </Link>
              <Link className="quiet-link" to="/auth">
                Sign in
              </Link>
            </nav>
          </>
        )}
      </header>
      <Outlet />
      {!session && (
        <footer className="site-footer">
          <span>Made for the Nhost team.</span>
          <span>One conversation at a time.</span>
        </footer>
      )}
    </div>
  );
}

function NotFound() {
  return (
    <main id="main-content" className="not-found" tabIndex={-1}>
      <p className="eyebrow">A small detour</p>
      <h1>This page isn’t here.</h1>
      <p>Let’s take you back to a familiar place.</p>
      <Link className="primary-link" to="/">
        Back to welcome <span aria-hidden="true">↗</span>
      </Link>
    </main>
  );
}

const rootRoute = createRootRoute({ component: Layout, notFoundComponent: NotFound });
const welcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: Welcome,
});
const authRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/auth",
  component: AuthPage,
});
const oauth2LoginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/oauth2/login",
  validateSearch: (search: Record<string, unknown>) => ({
    request_id: typeof search.request_id === "string" ? search.request_id : "",
  }),
  component: () => {
    const { request_id } = oauth2LoginRoute.useSearch();
    return <OAuth2LoginPage key={request_id} requestId={request_id} />;
  },
});
const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/workspace",
  component: Workspace,
});
const facilitatorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/facilitate",
  component: () => <Workspace appRole="facilitator" />,
});
const sessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sessions/$sessionId",
  validateSearch: (search: Record<string, unknown>): { question?: string } =>
    typeof search.question === "string" ? { question: search.question } : {},
  component: () => <Workspace sessionId={sessionRoute.useParams().sessionId} />,
});
const facilitatorSessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/facilitate/$sessionId",
  component: () => {
    const { sessionId } = facilitatorSessionRoute.useParams();
    // "new" is an unsaved draft, created only when its Save is pressed.
    return sessionId === "new" ? (
      <Workspace appRole="facilitator" draft />
    ) : (
      <Workspace appRole="facilitator" sessionId={sessionId} />
    );
  },
});
const boardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/facilitate/$sessionId/questions/$questionId",
  component: () => {
    const { sessionId, questionId } = boardRoute.useParams();
    return <Workspace appRole="facilitator" sessionId={sessionId} questionId={questionId} />;
  },
});
const participantBoardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sessions/$sessionId/questions/$questionId",
  component: () => {
    const { sessionId, questionId } = participantBoardRoute.useParams();
    return <Workspace sessionId={sessionId} questionId={questionId} />;
  },
});
const routeTree = rootRoute.addChildren([
  welcomeRoute,
  authRoute,
  oauth2LoginRoute,
  workspaceRoute,
  facilitatorRoute,
  sessionRoute,
  facilitatorSessionRoute,
  boardRoute,
  participantBoardRoute,
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    history,
    defaultPreload: "intent",
    scrollRestoration: true,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
