/*
  config.js — public settings for the browser.

  Fill in the two Supabase values from Supabase → Project Settings → API Keys.
  Both are PUBLIC by design (Row Level Security protects the data), so they
  are safe in this file and on GitHub.

  NEVER put the service_role / secret key here. db.js refuses to start if it sees one.
*/
window.SHARKSHEET_CONFIG = {
  supabaseUrl: "", // e.g. "https://abcdefghijkl.supabase.co"
  supabaseAnonKey: "", // the anon / publishable key (starts with "eyJ" or "sb_publishable_")

  xHandle: "", // X (Twitter) handle without the @, once confirmed

  // First day of the betting season for the "Season" filter on /record.
  // null = automatic: September 1 (most recent).
  seasonStart: null,
};
