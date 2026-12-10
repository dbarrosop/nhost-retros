-- Reconcile the legacy prompts with native GraphQL tools without replacing agent rows.
UPDATE ai.agents
SET instructions = replace(
    replace(instructions, $old$Do not claim to save
or change anything.$old$, $new$Say a change was saved only after an approved GraphQL mutation returned success.$new$),
    $old$Use only supplied cards; if the snapshot is partial, say so.$old$, $new$Use only cards from the newest snapshot or from GraphQL reads scoped to this question;
if you cannot confirm the full board, say the data is partial.$new$
)
WHERE id IN ('9545e0c3-2b54-4fdc-b917-b1152db1783f', 'a03e696b-672e-47ff-9931-ca5dac0ba588')
  AND strpos(instructions, '[Retro native GraphQL tools]') > 0;
