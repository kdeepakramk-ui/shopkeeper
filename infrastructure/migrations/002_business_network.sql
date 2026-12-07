ALTER TABLE organizations
  ADD COLUMN is_discoverable boolean NOT NULL DEFAULT false;

CREATE TABLE organization_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_organization_id uuid NOT NULL
    REFERENCES organizations(id) ON DELETE CASCADE,
  recipient_organization_id uuid NOT NULL
    REFERENCES organizations(id) ON DELETE CASCADE,
  requested_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  responded_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  relationship_type text NOT NULL
    CHECK (relationship_type IN ('supplier', 'customer', 'partner', 'other')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'disconnected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK (requester_organization_id <> recipient_organization_id)
);

CREATE UNIQUE INDEX organization_connections_active_pair_idx
  ON organization_connections (
    LEAST(requester_organization_id, recipient_organization_id),
    GREATEST(requester_organization_id, recipient_organization_id)
  )
  WHERE status IN ('pending', 'accepted');

CREATE INDEX organization_connections_requester_idx
  ON organization_connections (requester_organization_id, status, created_at DESC);

CREATE INDEX organization_connections_recipient_idx
  ON organization_connections (recipient_organization_id, status, created_at DESC);

CREATE TABLE network_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL
    REFERENCES organization_connections(id) ON DELETE CASCADE,
  actor_organization_id uuid NOT NULL
    REFERENCES organizations(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  event_type text NOT NULL
    CHECK (event_type IN (
      'connection_accepted',
      'connection_disconnected',
      'profile_updated',
      'announcement'
    )),
  content text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (event_type = 'announcement' AND content IS NOT NULL)
    OR (event_type <> 'announcement' AND content IS NULL)
  )
);

CREATE INDEX network_activity_connection_created_idx
  ON network_activity (connection_id, created_at DESC, id DESC);
