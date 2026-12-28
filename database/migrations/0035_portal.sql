-- Apply under the same migration account as 0003. Never grant the agent read access to credentials.
BEGIN;
SET LOCAL ROLE greensystem;
CREATE SCHEMA portal AUTHORIZATION greensystem;
COMMENT ON SCHEMA portal IS '园区与企业协同业务';
CREATE TABLE portal.account (
 login text PRIMARY KEY, org text NOT NULL REFERENCES core.org_node(code),
 verifier text NOT NULL, active boolean NOT NULL DEFAULT true, revision int NOT NULL DEFAULT 1
);
COMMENT ON TABLE portal.account IS '企业登录绑定，停用或重置后旧会话失效';
COMMENT ON COLUMN portal.account.login IS '账号';
COMMENT ON COLUMN portal.account.org IS '绑定的企业代码';
COMMENT ON COLUMN portal.account.verifier IS '带独立随机盐的 scrypt 验证值，仅限身份验证';
COMMENT ON COLUMN portal.account.active IS '是否允许登录';
COMMENT ON COLUMN portal.account.revision IS '会话失效版本';
CREATE TABLE portal.entry (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 org text NOT NULL REFERENCES core.org_node(code), kind text NOT NULL, ref text NOT NULL,
 state text NOT NULL, body jsonb NOT NULL, actor text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), is_current boolean NOT NULL DEFAULT true,
 batch_id bigint NOT NULL REFERENCES raw.import_batch(batch_id)
);
CREATE UNIQUE INDEX entry_current ON portal.entry(org,kind,ref) WHERE is_current;
COMMENT ON TABLE portal.entry IS '业务单据、月报、审核与快照，按企业类别及业务键保留历次版本';
COMMENT ON COLUMN portal.entry.id IS '版本流水号';
COMMENT ON COLUMN portal.entry.org IS '企业或园区代码';
COMMENT ON COLUMN portal.entry.kind IS '业务类别';
COMMENT ON COLUMN portal.entry.ref IS '同一单据跨版本的业务键';
COMMENT ON COLUMN portal.entry.state IS '当前办理状态';
COMMENT ON COLUMN portal.entry.body IS '单据明细、依据和核算快照';
COMMENT ON COLUMN portal.entry.actor IS '操作账号';
COMMENT ON COLUMN portal.entry.created_at IS '操作时间';
COMMENT ON COLUMN portal.entry.is_current IS '是否为有效版本';
COMMENT ON COLUMN portal.entry.batch_id IS '导入或操作批次';
GRANT USAGE ON SCHEMA portal TO green_app;
GRANT SELECT,INSERT,UPDATE ON portal.account,portal.entry TO green_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA portal TO green_app;
RESET ROLE;
INSERT INTO audit.schema_migration(version,description) VALUES ('0035','企业登录绑定、能碳业务单据、审核与报表快照');
COMMIT;
