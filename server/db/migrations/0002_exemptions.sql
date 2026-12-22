CREATE TABLE `exemptions` (
	`tree_id` integer NOT NULL,
	`individual_id` integer NOT NULL,
	`field` text NOT NULL,
	`author_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`tree_id`, `individual_id`, `field`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tree_id`,`individual_id`) REFERENCES `individuals`(`tree_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "exemptions_origin" CHECK("exemptions"."origin" in ('import', 'manual', 'claude')),
	CONSTRAINT "exemptions_status" CHECK("exemptions"."status" in ('official', 'draft'))
);
--> statement-breakpoint
ALTER TABLE `events` ADD `has_proof` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Arbres déjà importés : la même lecture que core/gedcom/project.ts, sans demander de réimport.
-- Le énième événement d'une sorte dans la table est la énième structure de cette sorte dans la fiche.
WITH `structures` AS (
  SELECT r.`tree_id`, r.`id`, json_extract(c.`value`, '$.tag') AS tag, c.`value` AS structure,
    row_number() OVER (PARTITION BY r.`id`, json_extract(c.`value`, '$.tag') ORDER BY c.`key`) AS place
  FROM `records` r, json_each(r.`structure`, '$.children') c
  WHERE r.`kind` IN ('INDI', 'FAM')
    AND (r.`structure` LIKE '%"tag":"SOUR"%' OR r.`structure` LIKE '%"tag":"OBJE"%')
), `ranked` AS (
  SELECT `tree_id`, `record_id`, `position`, `tag`, row_number() OVER (PARTITION BY `record_id`, `tag` ORDER BY `position`) AS place
  FROM `events`
)
UPDATE `events` SET `has_proof` = true WHERE (`tree_id`, `record_id`, `position`) IN (
  SELECT e.`tree_id`, e.`record_id`, e.`position`
  FROM `ranked` e JOIN `structures` s ON s.`tree_id` = e.`tree_id` AND s.`id` = e.`record_id` AND s.tag = e.`tag` AND s.place = e.place
  WHERE EXISTS (
    SELECT 1 FROM json_tree(s.structure) d
    WHERE d.`type` = 'object'
      AND json_extract(d.`value`, '$.tag') IN ('SOUR', 'OBJE')
      AND (json_extract(d.`value`, '$.pointer') IS NOT '@VOID@' OR json_array_length(d.`value`, '$.children') > 0)
  )
);
--> statement-breakpoint
INSERT INTO `events` (`tree_id`, `record_id`, `position`, `tag`, `value`, `value_key`, `has_proof`)
SELECT r.`tree_id`, r.`id`,
  (SELECT count(*) FROM `events` e WHERE e.`tree_id` = r.`tree_id` AND e.`record_id` = r.`id`) + row_number() OVER (PARTITION BY r.`id` ORDER BY c.`key`) - 1,
  'NO', json_extract(c.`value`, '$.payload'), lower(json_extract(c.`value`, '$.payload')),
  EXISTS (
    SELECT 1 FROM json_tree(c.`value`) d
    WHERE d.`type` = 'object'
      AND json_extract(d.`value`, '$.tag') IN ('SOUR', 'OBJE')
      AND (json_extract(d.`value`, '$.pointer') IS NOT '@VOID@' OR json_array_length(d.`value`, '$.children') > 0)
  )
FROM `records` r, json_each(r.`structure`, '$.children') c
WHERE r.`kind` IN ('INDI', 'FAM')
  AND r.`structure` LIKE '%"tag":"NO"%'
  AND json_extract(c.`value`, '$.tag') = 'NO'
  AND json_extract(c.`value`, '$.payload') <> ''
  AND NOT EXISTS (SELECT 1 FROM json_each(c.`value`, '$.children') d WHERE json_extract(d.`value`, '$.tag') = 'DATE');
