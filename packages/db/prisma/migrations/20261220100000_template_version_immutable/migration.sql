-- Published template versions are immutable: documents and snapshots pin
-- (template_id, version), so rewriting one would change existing documents
-- and past PDFs. Prisma's schema can't express triggers, so this lives in
-- its own migration. Idempotent, for databases that had the old manual
-- script applied.
CREATE OR REPLACE FUNCTION tpl_immutable() RETURNS trigger AS $$
BEGIN
  IF old.status = 'PUBLISHED' THEN
    RAISE EXCEPTION 'template version %@% is published and immutable', old.template_id, old.version;
  END IF;
  RETURN new;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tpl_no_update ON "template_versions";
CREATE TRIGGER tpl_no_update BEFORE UPDATE ON "template_versions"
  FOR EACH ROW EXECUTE FUNCTION tpl_immutable();
