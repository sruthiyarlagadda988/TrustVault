ALTER TABLE documents
  ADD CONSTRAINT documents_id_owner_unique UNIQUE (id, owner_id);

ALTER TABLE document_shares
  ADD COLUMN owner_id uuid,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

UPDATE document_shares s
SET owner_id = d.owner_id
FROM documents d
WHERE d.id = s.document_id;

ALTER TABLE document_shares
  ALTER COLUMN owner_id SET NOT NULL,
  ADD CONSTRAINT document_shares_owner_user_fkey
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT document_shares_document_owner_fkey
    FOREIGN KEY (document_id, owner_id)
    REFERENCES documents(id, owner_id) ON DELETE RESTRICT,
  ADD CONSTRAINT document_shares_not_self_check
    CHECK (owner_id <> user_id);

CREATE INDEX document_shares_owner_document_history_idx
  ON document_shares (owner_id, document_id, created_at DESC);
CREATE INDEX document_shares_document_history_idx
  ON document_shares (document_id, created_at DESC);
