CREATE TABLE documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version >= 1),
  document_type text NOT NULL CHECK (
    document_type IN (
      'invoice',
      'purchase_order',
      'quotation',
      'receipt',
      'credit_note'
    )
  ),
  document_number text NOT NULL,
  connection_id uuid REFERENCES organization_connections(id) ON DELETE RESTRICT,
  issuer_organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  recipient_organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  CHECK (issuer_organization_id <> recipient_organization_id),
  issue_date date NOT NULL,
  due_date date,
  CHECK (due_date IS NULL OR due_date >= issue_date),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  subtotal_amount numeric(19, 4) NOT NULL CHECK (subtotal_amount >= 0),
  tax_total_amount numeric(19, 4) NOT NULL DEFAULT 0 CHECK (tax_total_amount >= 0),
  discount_total_amount numeric(19, 4) NOT NULL DEFAULT 0 CHECK (discount_total_amount >= 0),
  total_amount numeric(19, 4) NOT NULL CHECK (total_amount >= 0),
  notes text,
  status text NOT NULL DEFAULT 'draft' CHECK (
    status IN (
      'draft',
      'sent',
      'delivered',
      'acknowledged',
      'rejected',
      'cancelled'
    )
  ),
  source_system text,
  external_reference_id text,
  external_payload jsonb,
  sent_at timestamptz,
  delivered_at timestamptz,
  acknowledged_at timestamptz,
  rejected_at timestamptz,
  rejection_reason text,
  cancelled_at timestamptz,
  created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX documents_issuer_number_active_idx
  ON documents (issuer_organization_id, document_type, document_number)
  WHERE status <> 'cancelled';

CREATE UNIQUE INDEX documents_external_ref_idx
  ON documents (issuer_organization_id, source_system, external_reference_id)
  WHERE source_system IS NOT NULL AND external_reference_id IS NOT NULL;

CREATE INDEX documents_issuer_updated_idx
  ON documents (issuer_organization_id, updated_at DESC, id DESC);

CREATE INDEX documents_recipient_updated_idx
  ON documents (recipient_organization_id, updated_at DESC, id DESC)
  WHERE status <> 'draft';

CREATE TABLE document_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  line_number integer NOT NULL CHECK (line_number >= 1),
  description text NOT NULL,
  sku text,
  quantity numeric(19, 4) NOT NULL CHECK (quantity > 0),
  unit_price numeric(19, 4) NOT NULL CHECK (unit_price >= 0),
  tax_amount numeric(19, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  discount_amount numeric(19, 4) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  line_total numeric(19, 4) NOT NULL CHECK (line_total >= 0),
  UNIQUE (document_id, line_number)
);

CREATE TABLE document_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  uploaded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  storage_key text NOT NULL UNIQUE,
  checksum_sha256 char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX document_attachments_document_idx
  ON document_attachments (document_id, created_at ASC);

CREATE TABLE document_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  actor_organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (
    event_type IN (
      'created',
      'updated',
      'sent',
      'delivered',
      'acknowledged',
      'rejected',
      'cancelled'
    )
  ),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX document_events_document_created_idx
  ON document_events (document_id, created_at ASC, id ASC);

CREATE TABLE document_idempotency_keys (
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  operation text NOT NULL,
  idempotency_key text NOT NULL,
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, operation, idempotency_key)
);
