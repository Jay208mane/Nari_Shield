/**
 * NARI-SHIELD Police Assistance Controller
 *
 * Proxies Google Places API (New) nearby search for verified police stations.
 * The server-side API key is NEVER exposed to the mobile app or in client responses.
 *
 * Official Indian emergency helplines are returned as verified fallbacks
 * when third-party cloud APIs are unavailable, disabled, or offline.
 */

// Official verified Indian emergency helplines
const VERIFIED_INDIAN_HELPLINES = [
  {
    id: 'erss-112',
    name: 'National Emergency (ERSS)',
    number: '112',
    category: 'All Emergencies',
    description: 'Unified 24x7 emergency helpline for Police, Fire, and Ambulance across all States and UTs in India.',
    verified: true,
    source: 'Ministry of Home Affairs (MHA), Government of India (112.gov.in)',
  },
  {
    id: 'police-100',
    name: 'Police Control Room',
    number: '100',
    category: 'Police',
    description: 'Traditional emergency police number (integrated with 112 ERSS across most Indian states).',
    verified: true,
    source: 'State Police Departments & MHA',
  },
  {
    id: 'women-1091',
    name: 'Women Helpline (Emergency)',
    number: '1091',
    category: 'Women Safety',
    description: '24x7 dedicated emergency assistance for women in distress or facing danger.',
    verified: true,
    source: 'National Crime Records Bureau (NCRB) & State Police Forces',
  },
  {
    id: 'women-181',
    name: 'Women Helpline (Domestic / MWCD)',
    number: '181',
    category: 'Women Safety',
    description: 'Toll-free 24-hour helpline supporting women affected by violence, connected to One-Stop Centres.',
    verified: true,
    source: 'Ministry of Women and Child Development (MWCD), Government of India',
  },
  {
    id: 'ncw-7827170170',
    name: 'National Commission for Women',
    number: '7827170170',
    category: 'Women Safety',
    description: '24x7 national helpline for complaints of violence, harassment, and stalking.',
    verified: true,
    source: 'National Commission for Women (ncw.nic.in)',
  },
];

/**
 * Call Google Places API (New) searchNearby
 */
async function queryGooglePlacesNew(lat, lng, radiusMeters, apiKey) {
  const url = 'https://places.googleapis.com/v1/places:searchNearby';

  const requestBody = {
    includedTypes: ['police'],
    maxResultCount: 20,
    locationRestriction: {
      circle: {
        center: {
          latitude: parseFloat(lat),
          longitude: parseFloat(lng),
        },
        radius: radiusMeters,
      },
    },
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask':
        'places.id,places.displayName,places.formattedAddress,places.location,places.nationalPhoneNumber,places.rating',
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(8000), // 8-second timeout to prevent hung requests
  });

  const data = await response.json();
  return { status: response.status, data };
}

/**
 * GET /api/police/nearby?lat=XX&lng=YY&radius=5000
 *
 * Query params:
 *  - lat: latitude (-90 to 90)
 *  - lng: longitude (-180 to 180)
 *  - radius: search radius in metres (default: 5000, max: 20000)
 */
const getNearbyPolice = async (req, res) => {
  const { lat, lng, radius = 5000 } = req.query;

  // Validate coordinates
  const parsedLat = parseFloat(lat);
  const parsedLng = parseFloat(lng);

  if (
    lat == null ||
    lng == null ||
    isNaN(parsedLat) ||
    isNaN(parsedLng) ||
    parsedLat < -90 ||
    parsedLat > 90 ||
    parsedLng < -180 ||
    parsedLng > 180
  ) {
    return res.status(400).json({
      success: false,
      message: 'Valid lat (-90 to 90) and lng (-180 to 180) query parameters are required.',
    });
  }

  const radiusMeters = Math.min(Math.max(parseFloat(radius) || 5000, 500), 20000);
  const mapQuery = `police stations near ${parsedLat},${parsedLng}`;
  const directMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`;

  const fallbackData = {
    emergencyHelplines: VERIFIED_INDIAN_HELPLINES,
    fallback: {
      query: mapQuery,
      mapsUrl: directMapsUrl,
    },
    disclaimer:
      'Viewing station listings or calling a helpline does not automatically dispatch police. In an immediate life-threatening emergency, call 112 directly.',
  };

  const apiKey = process.env.GOOGLE_MAPS_API_KEY;

  // Case 1: API Key not configured or placeholder
  if (!apiKey || apiKey === 'YOUR_GOOGLE_MAPS_API_KEY') {
    return res.status(200).json({
      success: true,
      configured: false,
      source: 'unavailable',
      reason: 'key_not_configured',
      message: 'Google Maps API key is not configured on this server. Fallback options available.',
      count: 0,
      stations: [],
      ...fallbackData,
    });
  }

  // Case 2: Attempt Google Places API (New) query
  try {
    const { status, data } = await queryGooglePlacesNew(parsedLat, parsedLng, radiusMeters, apiKey);

    // 2.1: Success response
    if (status === 200) {
      const placesList = Array.isArray(data.places) ? data.places : [];

      const stations = placesList.map((place) => ({
        id: place.id,
        name: place.displayName?.text || 'Police Station',
        address: place.formattedAddress || 'Address unavailable',
        lat: place.location?.latitude ?? null,
        lng: place.location?.longitude ?? null,
        phone: place.nationalPhoneNumber || null,
        rating: place.rating ?? null,
        source: 'google_places_new',
      }));

      return res.status(200).json({
        success: true,
        configured: true,
        source: 'google_places_new',
        count: stations.length,
        stations,
        ...fallbackData,
      });
    }

    // 2.2: Permission Denied or API Not Enabled on Google Cloud
    if (status === 403) {
      const errReason = data?.error?.details?.[0]?.reason || 'PERMISSION_DENIED';
      return res.status(200).json({
        success: true,
        configured: false,
        source: 'unavailable',
        reason: errReason === 'SERVICE_DISABLED' ? 'places_api_disabled' : 'permission_denied',
        message: 'Google Places API (New) is not enabled or lacks permission on this Google Cloud project.',
        count: 0,
        stations: [],
        ...fallbackData,
      });
    }

    // 2.3: Quota limit reached
    if (status === 429) {
      return res.status(200).json({
        success: true,
        configured: true,
        source: 'unavailable',
        reason: 'quota_exceeded',
        message: 'Google Places API daily or per-minute quota has been exceeded.',
        count: 0,
        stations: [],
        ...fallbackData,
      });
    }

    // 2.4: Other unexpected Google Cloud error
    return res.status(200).json({
      success: true,
      configured: false,
      source: 'unavailable',
      reason: 'places_api_error',
      message: `Google Places API returned status ${status}.`,
      count: 0,
      stations: [],
      ...fallbackData,
    });
  } catch (error) {
    const isTimeout = error.name === 'TimeoutError' || error.message?.includes('timeout');

    return res.status(200).json({
      success: true,
      configured: true,
      source: 'unavailable',
      reason: isTimeout ? 'timeout' : 'network_error',
      message: isTimeout
        ? 'Google Places API request timed out.'
        : 'Failed to connect to Google Places API.',
      count: 0,
      stations: [],
      ...fallbackData,
    });
  }
};

module.exports = { getNearbyPolice, VERIFIED_INDIAN_HELPLINES };
