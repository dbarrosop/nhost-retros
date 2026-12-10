-- Restore the previous prompt phrases without changing tool configuration or chats.
UPDATE ai.agents
SET instructions = replace(
    replace(instructions, $old$Say a change was saved only after an approved GraphQL mutation returned success.$old$, $new$Do not claim to save
or change anything.$new$),
    $old$Use only cards from the newest snapshot or from GraphQL reads scoped to this question;
if you cannot confirm the full board, say the data is partial.$old$, $new$Use only supplied cards; if the snapshot is partial, say so.$new$
)
WHERE id IN ('9545e0c3-2b54-4fdc-b917-b1152db1783f', 'a03e696b-672e-47ff-9931-ca5dac0ba588')
  AND strpos(instructions, '[Retro native GraphQL tools]') > 0;
