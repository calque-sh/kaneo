-- What Kaneo's schema needs before Calque can serve its boards.
--
-- A member may read a workspace and some of its projects. Every row a page
-- holds therefore says which of the two it belongs to, in one column that
-- leads its key: the workspace's id or the project's. Ids are CUIDs, so the
-- two never collide.
BEGIN;

-- Child rows name their task and not its project. The trigger fills the
-- project, and the foreign key on both moves them along when the task moves.
ALTER TABLE label ADD COLUMN scope_id text;
ALTER TABLE external_link ADD COLUMN scope_id text;

CREATE FUNCTION calque_label_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.scope_id := COALESCE(
    (SELECT project_id FROM task WHERE id = NEW.task_id FOR KEY SHARE),
    NEW.workspace_id);
  RETURN NEW;
END $$;
CREATE FUNCTION calque_link_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.scope_id :=
    (SELECT project_id FROM task WHERE id = NEW.task_id FOR KEY SHARE);
  RETURN NEW;
END $$;
CREATE TRIGGER calque_scope BEFORE INSERT OR UPDATE OF task_id, workspace_id
  ON label FOR EACH ROW EXECUTE FUNCTION calque_label_scope();
CREATE TRIGGER calque_scope BEFORE INSERT OR UPDATE OF task_id
  ON external_link FOR EACH ROW EXECUTE FUNCTION calque_link_scope();

UPDATE label SET task_id = task_id;
UPDATE external_link SET task_id = task_id;
ALTER TABLE label ALTER COLUMN scope_id SET NOT NULL;
ALTER TABLE external_link ALTER COLUMN scope_id SET NOT NULL;

CREATE UNIQUE INDEX task_scope ON task (project_id, id);
ALTER TABLE label ADD CONSTRAINT label_scope_fkey
  FOREIGN KEY (scope_id, task_id) REFERENCES task (project_id, id)
  ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE external_link ADD CONSTRAINT external_link_scope_fkey
  FOREIGN KEY (scope_id, task_id) REFERENCES task (project_id, id)
  ON UPDATE CASCADE ON DELETE CASCADE;

-- A link joins two tasks, whose projects may differ, so each end gets a row in
-- its own task's project. Both ends of a link inside one project are there.
CREATE TABLE task_link (
  scope_id text NOT NULL,
  relation_id text NOT NULL REFERENCES task_relation(id) ON DELETE CASCADE,
  task_is text NOT NULL CHECK (task_is IN ('source', 'target')),
  task_id text NOT NULL,
  other_task_id text NOT NULL,
  relation_type text NOT NULL,
  PRIMARY KEY (scope_id, relation_id, task_is),
  UNIQUE (relation_id, task_is),
  FOREIGN KEY (scope_id, task_id) REFERENCES task (project_id, id)
    ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE INDEX task_link_task ON task_link (scope_id, task_id);
CREATE FUNCTION calque_link_ends() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    DELETE FROM task_link WHERE relation_id = OLD.id;
  END IF;
  INSERT INTO task_link
  SELECT task.project_id, NEW.id, ends.task_is, task.id, ends.other, NEW.relation_type
  FROM (VALUES ('source', NEW.source_task_id, NEW.target_task_id),
               ('target', NEW.target_task_id, NEW.source_task_id))
         AS ends(task_is, task_id, other)
  JOIN task ON task.id = ends.task_id
  FOR KEY SHARE OF task;
  RETURN NULL;
END $$;
CREATE TRIGGER calque_ends AFTER INSERT OR UPDATE ON task_relation
  FOR EACH ROW EXECUTE FUNCTION calque_link_ends();
UPDATE task_relation SET id = id;

-- A board shows its members' names and pictures. "user" also holds e-mail
-- addresses and names no workspace, so members get a projection.
CREATE TABLE member_profile (
  workspace_id text NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  name text NOT NULL,
  image text,
  PRIMARY KEY (workspace_id, user_id)
);
CREATE FUNCTION calque_profile_of_member() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    DELETE FROM member_profile
    WHERE workspace_id = OLD.workspace_id AND user_id = OLD.user_id;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    INSERT INTO member_profile
    SELECT NEW.workspace_id, id, name, image FROM "user" WHERE id = NEW.user_id
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END $$;
CREATE FUNCTION calque_profile_of_user() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE member_profile SET name = NEW.name, image = NEW.image
  WHERE user_id = NEW.id;
  RETURN NULL;
END $$;
CREATE TRIGGER calque_profile
  AFTER INSERT OR DELETE OR UPDATE OF workspace_id, user_id ON workspace_member
  FOR EACH ROW EXECUTE FUNCTION calque_profile_of_member();
CREATE TRIGGER calque_profile AFTER UPDATE OF name, image ON "user"
  FOR EACH ROW EXECUTE FUNCTION calque_profile_of_user();
INSERT INTO member_profile
SELECT m.workspace_id, u.id, u.name, u.image
FROM workspace_member m JOIN "user" u ON u.id = m.user_id
ON CONFLICT DO NOTHING;

-- Every table is keyed by its scope first, beside its own primary key.
CREATE UNIQUE INDEX column_scope ON "column" (project_id, id);
CREATE UNIQUE INDEX label_scope ON label (scope_id, id);
CREATE UNIQUE INDEX external_link_scope ON external_link (scope_id, id);
ALTER TABLE task REPLICA IDENTITY USING INDEX task_scope;
ALTER TABLE "column" REPLICA IDENTITY USING INDEX column_scope;
ALTER TABLE label REPLICA IDENTITY USING INDEX label_scope;
ALTER TABLE external_link REPLICA IDENTITY USING INDEX external_link_scope;
COMMIT;
