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
  (1, '/images/bosses/thornmaw.webp'::jsonb),
  (2, '/images/bosses/whisperingswarm.webp'::jsonb),
  (3, '/images/bosses/grulk.webp'::jsonb),
  (4, '/images/bosses/cindra.webp'::jsonb),
  (5, '/images/bosses/captainmurk.webp'::jsonb),
  (6, '/images/bosses/theabyssalmaw.webp'::jsonb),
  (7, '/images/bosses/sirenofthestilltide.webp'::jsonb),
  (8, '/images/bosses/theleviathansshadow.webp'::jsonb),
  (9, '/images/bosses/groveguardian.webp'::jsonb),
  (10, '/images/bosses/theechoinghollow.webp'::jsonb),
  (11, '/images/bosses/slag.webp'::jsonb),
  (12, '/images/bosses/theveinworm.webp'::jsonb),
  (13, '/images/bosses/duskrunner.webp'::jsonb),
  (14, '/images/bosses/thedustdevilchoir.webp'::jsonb),
  (15, '/images/bosses/kaelthebranded.webp'::jsonb),
  (16, '/images/bosses/thegrazefire.webp'::jsonb),
  (17, '/images/bosses/sporecrown.webp'::jsonb),
  (18, '/images/bosses/thecrystalmimic.webp'::jsonb),
  (19, '/images/bosses/gloomweaverprime.webp'::jsonb),
  (20, '/images/bosses/thedepthwarden.webp'::jsonb),
  (21, '/images/bosses/thebreachhorde.webp'::jsonb),
  (22, '/images/bosses/nightshade.webp'::jsonb),
  (23, '/images/bosses/thesiegeengine.webp'::jsonb),
  (24, '/images/bosses/thetraitorsshadow.webp'::jsonb),
  (25, '/images/bosses/theanvilguardian.webp'::jsonb),
  (26, '/images/bosses/thetrialofflame.webp'::jsonb),
  (27, '/images/bosses/echoofthefirstbearer.webp'::jsonb),
  (28, '/images/bosses/thereforging.webp'::jsonb),
  (29, '/images/bosses/lordcinder.webp'::jsonb),
  (30, '/images/bosses/thecourtjester.webp'::jsonb),
  (31, '/images/bosses/theashenduchess.webp'::jsonb),
  (32, '/images/bosses/thehollowthrone.webp'::jsonb),
  (33, '/images/bosses/thefirstforgetting.webp'::jsonb),
  (34, '/images/bosses/thebrokenera.webp'::jsonb),
  (35, '/images/bosses/theunremembered.webp'::jsonb),
  (36, '/images/bosses/thememorykeeperslock.webp'::jsonb),
  (37, '/images/bosses/theshadowself.webp'::jsonb),
  (38, '/images/bosses/themirrorhollow.webp'::jsonb),
  (39, '/images/bosses/thedivide.webp'::jsonb),
  (40, '/images/bosses/thereunionstest.webp'::jsonb),
  (41, '/images/bosses/generalapathy.webp'::jsonb),
  (42, '/images/bosses/generalignorance.webp'::jsonb),
  (43, '/images/bosses/generaldiscord.webp'::jsonb),
  (44, '/images/bosses/generaldecay.webp'::jsonb),
  (45, '/images/bosses/therootwarden.webp'::jsonb),
  (46, '/images/bosses/theembersquestion.webp'::jsonb),
  (47, '/images/bosses/thesourceguardian.webp'::jsonb),
  (48, '/images/bosses/therevelation.webp'::jsonb),
  (49, '/images/bosses/thehollowkingsgate.webp'::jsonb),
  (50, '/images/bosses/thehollowkingscourt.webp'::jsonb),
  (51, '/images/bosses/hollowking.webp'::jsonb),
  (52, '/images/bosses/thehollowkingfinalform.webp'::jsonb)
) AS m(week_number, image)
WHERE story_chapters.week_number = m.week_number;
