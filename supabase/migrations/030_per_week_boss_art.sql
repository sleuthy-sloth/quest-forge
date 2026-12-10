-- ============================================================
-- Quest Forge — Migration 030
-- Per-week boss art (Wave 6 overhaul): every chapter's battle sprite
-- config gains an `image` pointing at its own full-bleed painting, so the
-- boss you fight looks like the boss in the name. File naming follows the
-- victory-image convention already on main: lowercase concatenated boss
-- name (captainmurk, abyssalmaw, ...). Weeks with existing art reuse it.
--
-- APPLY ONLY ONCE the referenced files exist in public/images/bosses/
-- (npm run check:boss-art -- --strict). Until then configs fall back to
-- the family/sheet rendering.
-- ============================================================

UPDATE story_chapters
SET boss_sprite_config = jsonb_set(boss_sprite_config, '{image}', m.image)
FROM (VALUES
  (1, to_jsonb('/images/bosses/thornmaw.webp'::text)),
  (2, to_jsonb('/images/bosses/whisperingswarm.webp'::text)),
  (3, to_jsonb('/images/bosses/grulk.webp'::text)),
  (4, to_jsonb('/images/bosses/cindra.webp'::text)),
  (5, to_jsonb('/images/bosses/captainmurk.webp'::text)),
  (6, to_jsonb('/images/bosses/theabyssalmaw.webp'::text)),
  (7, to_jsonb('/images/bosses/sirenofthestilltide.webp'::text)),
  (8, to_jsonb('/images/bosses/theleviathansshadow.webp'::text)),
  (9, to_jsonb('/images/bosses/groveguardian.webp'::text)),
  (10, to_jsonb('/images/bosses/theechoinghollow.webp'::text)),
  (11, to_jsonb('/images/bosses/slag.webp'::text)),
  (12, to_jsonb('/images/bosses/theveinworm.webp'::text)),
  (13, to_jsonb('/images/bosses/duskrunner.webp'::text)),
  (14, to_jsonb('/images/bosses/thedustdevilchoir.webp'::text)),
  (15, to_jsonb('/images/bosses/kaelthebranded.webp'::text)),
  (16, to_jsonb('/images/bosses/thegrazefire.webp'::text)),
  (17, to_jsonb('/images/bosses/sporecrown.webp'::text)),
  (18, to_jsonb('/images/bosses/thecrystalmimic.webp'::text)),
  (19, to_jsonb('/images/bosses/gloomweaverprime.webp'::text)),
  (20, to_jsonb('/images/bosses/thedepthwarden.webp'::text)),
  (21, to_jsonb('/images/bosses/thebreachhorde.webp'::text)),
  (22, to_jsonb('/images/bosses/nightshade.webp'::text)),
  (23, to_jsonb('/images/bosses/thesiegeengine.webp'::text)),
  (24, to_jsonb('/images/bosses/thetraitorsshadow.webp'::text)),
  (25, to_jsonb('/images/bosses/theanvilguardian.webp'::text)),
  (26, to_jsonb('/images/bosses/thetrialofflame.webp'::text)),
  (27, to_jsonb('/images/bosses/echoofthefirstbearer.webp'::text)),
  (28, to_jsonb('/images/bosses/thereforging.webp'::text)),
  (29, to_jsonb('/images/bosses/lordcinder.webp'::text)),
  (30, to_jsonb('/images/bosses/thecourtjester.webp'::text)),
  (31, to_jsonb('/images/bosses/theashenduchess.webp'::text)),
  (32, to_jsonb('/images/bosses/thehollowthrone.webp'::text)),
  (33, to_jsonb('/images/bosses/thefirstforgetting.webp'::text)),
  (34, to_jsonb('/images/bosses/thebrokenera.webp'::text)),
  (35, to_jsonb('/images/bosses/theunremembered.webp'::text)),
  (36, to_jsonb('/images/bosses/thememorykeeperslock.webp'::text)),
  (37, to_jsonb('/images/bosses/theshadowself.webp'::text)),
  (38, to_jsonb('/images/bosses/themirrorhollow.webp'::text)),
  (39, to_jsonb('/images/bosses/thedivide.webp'::text)),
  (40, to_jsonb('/images/bosses/thereunionstest.webp'::text)),
  (41, to_jsonb('/images/bosses/generalapathy.webp'::text)),
  (42, to_jsonb('/images/bosses/generalignorance.webp'::text)),
  (43, to_jsonb('/images/bosses/generaldiscord.webp'::text)),
  (44, to_jsonb('/images/bosses/generaldecay.webp'::text)),
  (45, to_jsonb('/images/bosses/therootwarden.webp'::text)),
  (46, to_jsonb('/images/bosses/theembersquestion.webp'::text)),
  (47, to_jsonb('/images/bosses/thesourceguardian.webp'::text)),
  (48, to_jsonb('/images/bosses/therevelation.webp'::text)),
  (49, to_jsonb('/images/bosses/thehollowkingsgate.webp'::text)),
  (50, to_jsonb('/images/bosses/thehollowkingscourt.webp'::text)),
  (51, to_jsonb('/images/bosses/hollowking.webp'::text)),
  (52, to_jsonb('/images/bosses/thehollowkingfinalform.webp'::text))
) AS m(week_number, image)
WHERE story_chapters.week_number = m.week_number;
