/*
  where — tells the browser which country and state/province the visitor's
  connection comes from, using Netlify's built-in geolocation. js/site.js uses
  it to pick the age rule, helpline and licensed sportsbooks until the visitor
  chooses a location themselves.

  GET /api/where -> { "country": "CA", "region": "ON" }  (nulls when unknown)
  We don't store the IP address or anything else about the request.
*/
export default async (req, context) => {
  const geo = context.geo || {};
  const body = {
    country: (geo.country && geo.country.code) || null,
    region: (geo.subdivision && geo.subdivision.code) || null,
  };
  return new Response(JSON.stringify(body), {
    headers: {
      "content-type": "application/json",
      // Different for every visitor: never cache it in a shared cache.
      "cache-control": "private, no-store",
    },
  });
};

export const config = { path: "/api/where" };
