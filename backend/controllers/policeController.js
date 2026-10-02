const https = require('https');

/**
 * GET /api/police/nearby?lat=XX&lng=YY&radius=5000
 *
 * Proxies Google Places Nearby Search for police stations.
 * The API key stays on the server — never exposed to the mobile app.
 */
const getNearbyPolice = (req, res) => {
  const { lat, lng, radius = 5000 } = req.query;

  if (!lat || !lng || isNaN(parseFloat(lat)) || isNaN(parseFloat(lng))) {
    return res.status(400).json({
      success: false,
      message: 'Valid lat and lng query parameters are required.',
    });
  }

  const apiKey = process.env.GOOGLE_MAPS_API_KEY;

  if (!apiKey || apiKey === 'YOUR_GOOGLE_MAPS_API_KEY') {
    // Return a clear "not configured" response so the mobile screen can show
    // a helpful fallback instead of a generic error
    return res.status(503).json({
      success: false,
      configured: false,
      message: 'Google Maps API key not configured on this server. Set GOOGLE_MAPS_API_KEY in backend/.env.',
    });
  }

  const url =
    `https://maps.googleapis.com/maps/api/place/nearbysearch/json` +
    `?location=${encodeURIComponent(lat)},${encodeURIComponent(lng)}` +
    `&radius=${encodeURIComponent(radius)}` +
    `&type=police` +
    `&key=${apiKey}`;

  https.get(url, (googleRes) => {
    let data = '';
    googleRes.on('data', (chunk) => (data += chunk));
    googleRes.on('end', () => {
      try {
        const parsed = JSON.parse(data);

        if (parsed.status === 'REQUEST_DENIED') {
          return res.status(503).json({
            success: false,
            configured: false,
            message: 'Google Maps API key is invalid or missing Places API access.',
          });
        }

        const stations = (parsed.results || []).map((place) => ({
          id: place.place_id,
          name: place.name,
          address: place.vicinity,
          lat: place.geometry?.location?.lat,
          lng: place.geometry?.location?.lng,
          open: place.opening_hours?.open_now,
          rating: place.rating,
        }));

        res.status(200).json({
          success: true,
          configured: true,
          count: stations.length,
          stations,
        });
      } catch {
        res.status(502).json({ success: false, message: 'Failed to parse Places API response.' });
      }
    });
  }).on('error', (err) => {
    console.error('getNearbyPolice fetch error:', err.message);
    res.status(502).json({ success: false, message: 'Failed to reach Google Places API.' });
  });
};

module.exports = { getNearbyPolice };
