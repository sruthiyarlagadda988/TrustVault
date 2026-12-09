ALTER TABLE audit_events
  ADD COLUMN document_id uuid REFERENCES documents(id) ON DELETE RESTRICT,
  ADD COLUMN share_id uuid REFERENCES document_shares(id) ON DELETE RESTRICT,
  ADD COLUMN ip_address inet;

CREATE INDEX audit_events_document_time_idx
  ON audit_events (document_id, occurred_at DESC);
CREATE INDEX audit_events_share_time_idx
  ON audit_events (share_id, occurred_at DESC);
CREATE INDEX audit_events_action_time_idx
  ON audit_events (action, occurred_at DESC);

CREATE TRIGGER audit_events_append_only_truncate
BEFORE TRUNCATE ON audit_events
FOR EACH STATEMENT
EXECUTE FUNCTION prevent_audit_event_mutation();

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_events FROM PUBLIC;
