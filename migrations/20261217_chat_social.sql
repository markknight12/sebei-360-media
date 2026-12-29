-- One-time SQLite migration for existing SEBEI Chat databases.
-- server.js applies the equivalent migration idempotently at startup.
BEGIN IMMEDIATE;

ALTER TABLE users ADD COLUMN phone_e164 TEXT;
ALTER TABLE users ADD COLUMN last_seen_at TEXT;
CREATE UNIQUE INDEX users_phone_e164_unique
  ON users(phone_e164) WHERE phone_e164 IS NOT NULL;

ALTER TABLE direct_messages ADD COLUMN message_id TEXT;
ALTER TABLE direct_messages ADD COLUMN conversation_id TEXT;
ALTER TABLE direct_messages ADD COLUMN status TEXT NOT NULL DEFAULT 'sent'
  CHECK (status IN ('sent', 'delivered', 'seen'));
ALTER TABLE direct_messages ADD COLUMN delivered_at TEXT;
ALTER TABLE direct_messages ADD COLUMN seen_at TEXT;
UPDATE direct_messages
SET message_id = id,
    conversation_id = min(sender_id, recipient_id) || ':' || max(sender_id, recipient_id),
    status = CASE WHEN read_at IS NULL THEN 'sent' ELSE 'seen' END,
    delivered_at = read_at,
    seen_at = read_at
WHERE message_id IS NULL OR conversation_id IS NULL;
CREATE INDEX direct_messages_conversation_date
  ON direct_messages(conversation_id, created_at, message_id);

-- Preserve accepted relationships while upgrading the old unordered-pair table.
ALTER TABLE friendships RENAME TO friendships_legacy_accepted;
CREATE TABLE friendships (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'blocked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (requester_id <> recipient_id)
);
CREATE UNIQUE INDEX friendships_unique_pair
  ON friendships(min(requester_id, recipient_id), max(requester_id, recipient_id));
CREATE INDEX friendships_recipient_status ON friendships(recipient_id, status);
INSERT OR IGNORE INTO friendships (id, requester_id, recipient_id, status, created_at, updated_at)
SELECT lower(hex(randomblob(16))), user_a_id, user_b_id, 'accepted', created_at, created_at
FROM friendships_legacy_accepted;
INSERT OR IGNORE INTO friendships (id, requester_id, recipient_id, status, created_at, updated_at)
SELECT id, requester_id, recipient_id,
       CASE status WHEN 'rejected' THEN 'declined' ELSE status END,
       created_at, updated_at
FROM friend_requests
WHERE status IN ('pending', 'accepted', 'rejected');

CREATE TABLE message_request_decisions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  peer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('accepted')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, peer_id),
  CHECK (user_id <> peer_id)
);

COMMIT;
