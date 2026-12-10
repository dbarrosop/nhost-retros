UPDATE ai.agents
SET tools_config = tools_config - 'graphql',
    instructions = regexp_replace(instructions,
      E'\\n\\n\\[Retro native GraphQL tools\\](.|\\n)*?\\[/Retro native GraphQL tools\\]', '')
WHERE id IN ('9545e0c3-2b54-4fdc-b917-b1152db1783f', 'a03e696b-672e-47ff-9931-ca5dac0ba588')
  AND strpos(instructions, '[Retro native GraphQL tools]') > 0;
