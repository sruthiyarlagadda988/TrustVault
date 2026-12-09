ALTER TABLE documents
  ADD COLUMN uploaded_at timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT documents_original_filename_length_check
    CHECK (char_length(btrim(original_filename)) BETWEEN 1 AND 255),
  ADD CONSTRAINT documents_storage_key_random_name_check
    CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.blob$'),
  ADD CONSTRAINT documents_content_type_check
    CHECK (content_type IN (
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain'
    ));

CREATE INDEX documents_owner_uploaded_idx
  ON documents (owner_id, uploaded_at DESC, id);
