CREATE TRIGGER ministory_delete_chunks AFTER DELETE ON sessions
BEGIN
  DELETE FROM chunks WHERE sid=OLD.id;
END;
