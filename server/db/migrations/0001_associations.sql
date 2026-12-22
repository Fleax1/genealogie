CREATE TABLE `associations` (
	`tree_id` integer NOT NULL,
	`record_id` integer NOT NULL,
	`individual_id` integer NOT NULL,
	PRIMARY KEY(`tree_id`, `individual_id`, `record_id`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tree_id`,`record_id`) REFERENCES `records`(`tree_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tree_id`,`individual_id`) REFERENCES `individuals`(`tree_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `records_tree_xref` ON `records` (`tree_id`,`xref`);--> statement-breakpoint
-- Arbres déjà importés : la même lecture que core/gedcom/project.ts, sans demander de réimport.
INSERT INTO `associations` (`tree_id`, `record_id`, `individual_id`)
SELECT DISTINCT r.`tree_id`, r.`id`, (
  SELECT p.`id` FROM `records` p WHERE p.`tree_id` = r.`tree_id` AND p.`xref` = json_extract(s.`value`, '$.pointer') ORDER BY p.`position` LIMIT 1
) AS target
FROM `records` r, json_tree(r.`structure`) s
WHERE r.`kind` IN ('INDI', 'FAM')
  AND r.`structure` LIKE '%"tag":"ASSO"%'
  AND s.`type` = 'object'
  AND json_extract(s.`value`, '$.tag') = 'ASSO'
  AND EXISTS (SELECT 1 FROM `individuals` i WHERE i.`tree_id` = r.`tree_id` AND i.`id` = target);
