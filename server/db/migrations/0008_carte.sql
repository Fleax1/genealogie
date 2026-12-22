CREATE TABLE `place_positions` (
	`tree_id` integer NOT NULL,
	`place` text NOT NULL,
	`latitude` real NOT NULL,
	`longitude` real NOT NULL,
	`author_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`tree_id`, `place`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "place_positions_origin" CHECK("place_positions"."origin" in ('import', 'manual', 'claude')),
	CONSTRAINT "place_positions_status" CHECK("place_positions"."status" in ('official', 'draft'))
);
--> statement-breakpoint
ALTER TABLE `events` ADD `latitude` real;--> statement-breakpoint
ALTER TABLE `events` ADD `longitude` real;--> statement-breakpoint
-- Arbres déjà importés : la même lecture que core/gedcom/project.ts, sans demander de réimport.
-- Le énième événement d'une sorte dans la table est la énième structure de cette sorte dans la fiche.
WITH `structures` AS (
  SELECT r.`tree_id`, r.`id`, json_extract(c.`value`, '$.tag') AS tag, c.`value` AS structure,
    row_number() OVER (PARTITION BY r.`id`, json_extract(c.`value`, '$.tag') ORDER BY c.`key`) AS rank
  FROM `records` r, json_each(r.`structure`, '$.children') c
  WHERE r.`kind` IN ('INDI', 'FAM') AND r.`structure` LIKE '%"tag":"MAP"%'
), `located` AS (
  SELECT s.`tree_id`, s.`id`, s.tag, s.rank, json_extract(d.`value`, '$.tag') AS axis, trim(json_extract(d.`value`, '$.payload')) AS degrees
  FROM `structures` s, json_each(s.structure, '$.children') p, json_each(p.`value`, '$.children') m, json_each(m.`value`, '$.children') d
  WHERE json_extract(p.`value`, '$.tag') = 'PLAC' AND json_extract(m.`value`, '$.tag') = 'MAP' AND json_extract(d.`value`, '$.tag') IN ('LATI', 'LONG')
), `positions` AS (
  SELECT `tree_id`, `id`, tag, rank,
    max(CASE WHEN axis = 'LATI' AND degrees GLOB '[NSns][0-9]*' AND substr(degrees, 2) NOT GLOB '*[^0-9.]*' THEN CAST(substr(degrees, 2) AS REAL) * iif(upper(substr(degrees, 1, 1)) = 'N', 1, -1) END) AS latitude,
    max(CASE WHEN axis = 'LONG' AND degrees GLOB '[EWew][0-9]*' AND substr(degrees, 2) NOT GLOB '*[^0-9.]*' THEN CAST(substr(degrees, 2) AS REAL) * iif(upper(substr(degrees, 1, 1)) = 'E', 1, -1) END) AS longitude
  FROM `located` GROUP BY `tree_id`, `id`, tag, rank
), `ranked` AS (
  SELECT `tree_id`, `record_id`, `position`, `tag`, row_number() OVER (PARTITION BY `record_id`, `tag` ORDER BY `position`) AS rank
  FROM `events`
)
UPDATE `events` SET `latitude` = found.latitude, `longitude` = found.longitude
FROM (
  SELECT e.`tree_id`, e.`record_id`, e.`position`, p.latitude, p.longitude
  FROM `ranked` e JOIN `positions` p ON p.`tree_id` = e.`tree_id` AND p.`id` = e.`record_id` AND p.tag = e.`tag` AND p.rank = e.rank
  WHERE abs(p.latitude) <= 90 AND abs(p.longitude) <= 180
) AS found
WHERE `events`.`tree_id` = found.`tree_id` AND `events`.`record_id` = found.`record_id` AND `events`.`position` = found.`position` AND `events`.`place` IS NOT NULL;
