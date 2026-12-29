-- Apply under the same migration account as 0003. Never grant the agent read access to credentials.
BEGIN;
SET LOCAL ROLE greensystem;
CREATE SCHEMA portal AUTHORIZATION greensystem;
COMMENT ON SCHEMA portal IS '园区与企业协同业务';
-- A directory entry does not imply membership in the accounting boundary.
CREATE TABLE portal.subject (
 code text PRIMARY KEY,
 entry_id text UNIQUE REFERENCES core.enterprise_directory(entry_id),
 node_id bigint UNIQUE REFERENCES core.org_node(node_id),
 CHECK (node_id IS NOT NULL OR entry_id IS NOT NULL)
);
COMMENT ON TABLE portal.subject IS '登录主体与既有目录和核算对象的关联，不扩展核算对象树';
COMMENT ON COLUMN portal.subject.code IS '登录主体代码，未绑定核算对象的企业使用 DIR_ 前缀';
COMMENT ON COLUMN portal.subject.entry_id IS '园区目录条目主键';
COMMENT ON COLUMN portal.subject.node_id IS '经确认的核算节点，尚未关联则为空';
INSERT INTO portal.subject(code,entry_id,node_id)
 SELECT coalesce(n.code,'DIR_'||d.entry_id),d.entry_id,d.node_id
 FROM core.enterprise_directory d LEFT JOIN core.org_node n USING(node_id)
 WHERE d.entry_type='企业' OR (d.entry_type='品牌基地' AND n.node_type='enterprise' AND n.is_active);
INSERT INTO portal.subject(code,node_id)
 SELECT code,node_id FROM core.org_node WHERE code='XYEDZ';
CREATE VIEW portal.members AS
 SELECT s.code,s.node_id,s.entry_id,coalesce(d.name,n.name) AS name,
 CASE WHEN s.code='XYEDZ' THEN 'park' ELSE 'enterprise' END AS node_type,
 CASE WHEN s.code='XYEDZ' THEN n.is_active ELSE
   (d.entry_type='企业' OR (d.entry_type='品牌基地' AND s.node_id IS NOT NULL))
   AND d.node_id IS NOT DISTINCT FROM s.node_id
   AND (s.node_id IS NULL OR (n.is_active AND n.node_type='enterprise' AND n.code=s.code)) END AS is_active
 FROM portal.subject s LEFT JOIN core.org_node n USING(node_id)
 LEFT JOIN core.enterprise_directory d ON d.entry_id=s.entry_id;
COMMENT ON VIEW portal.members IS '目录登录对象，停用、类别变化或重新绑定后须重新核验';
GRANT SELECT ON portal.subject,portal.members TO green_app;
CREATE TABLE portal.account (
 login text PRIMARY KEY, org text NOT NULL REFERENCES portal.subject(code),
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
 org text NOT NULL REFERENCES portal.subject(code), kind text NOT NULL, ref text NOT NULL,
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
