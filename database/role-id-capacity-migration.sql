ALTER TABLE user_roles DROP FOREIGN KEY fk_user_roles_role;
ALTER TABLE roles MODIFY COLUMN id INT UNSIGNED NOT NULL AUTO_INCREMENT;
ALTER TABLE user_roles MODIFY COLUMN role_id INT UNSIGNED NOT NULL;
ALTER TABLE user_roles ADD CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles(id);
INSERT IGNORE INTO roles (name)
VALUES ('tenant'), ('property_owner'), ('agent'), ('agency'), ('developer'), ('verification_officer'), ('administrator');
