== VISUALS == 
 - On some phones, an on-solve animation (with the crawling lines) glitches. It seems to load chunk by chunk instead of showing a trail, on very new phones (Android).

== MECHANICS / BUG FIXES ==
 - If an existing player updates and is forced to shop, but has no money, what will happen? Ensure it doesn't get stuck.

== LEADERBOARD SERVER ==
 - Bonus stars should be counted toward top ranked players.

== TESTING AND DEPLOYMENT ==
 - GitHub release should netlify deploy test version, not production version.
 - Include enough tests to check version compatibility. The updated game should work not only for fresh players, but also for finished players and anything in between1. So simulate players of varying progress (try to find edge cases as well) encountering the new update, and check for errors.


== MONETIZATION AND MARKETING ==
 - (not yet) STAGE zeta completed: ask for a review. Honest review.