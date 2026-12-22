import { getStateByCode } from './gst.ts';

interface GeoPoint {
  label: string;
  lat: number;
  lng: number;
}

// Representative latitude/longitude coordinates for all Indian States & UTs (GST State Codes)
const STATE_COORDS: Record<string, GeoPoint> = {
  '01': { label: 'Srinagar, J&K', lat: 34.0837, lng: 74.7973 },
  '02': { label: 'Shimla, HP', lat: 31.1048, lng: 77.1734 },
  '03': { label: 'Ludhiana, Punjab', lat: 30.901, lng: 75.8573 },
  '04': { label: 'Chandigarh', lat: 30.7333, lng: 76.7794 },
  '05': { label: 'Dehradun, Uttarakhand', lat: 30.3165, lng: 78.0322 },
  '06': { label: 'Gurugram, Haryana', lat: 28.4595, lng: 77.0266 },
  '07': { label: 'New Delhi', lat: 28.6139, lng: 77.209 },
  '08': { label: 'Jaipur, Rajasthan', lat: 26.9124, lng: 75.7873 },
  '09': { label: 'Lucknow, UP', lat: 26.8467, lng: 80.9462 },
  '10': { label: 'Patna, Bihar', lat: 25.5941, lng: 85.1376 },
  '11': { label: 'Gangtok, Sikkim', lat: 27.3389, lng: 88.6065 },
  '12': { label: 'Itanagar, Arunachal', lat: 27.0844, lng: 93.6053 },
  '13': { label: 'Kohima, Nagaland', lat: 25.6751, lng: 94.1086 },
  '14': { label: 'Imphal, Manipur', lat: 24.817, lng: 93.9368 },
  '15': { label: 'Aizawl, Mizoram', lat: 23.7271, lng: 92.7176 },
  '16': { label: 'Agartala, Tripura', lat: 23.8315, lng: 91.2868 },
  '17': { label: 'Shillong, Meghalaya', lat: 25.5788, lng: 91.8933 },
  '18': { label: 'Guwahati, Assam', lat: 26.1445, lng: 91.7362 },
  '19': { label: 'Kolkata, WB', lat: 22.5726, lng: 88.3639 },
  '20': { label: 'Ranchi, Jharkhand', lat: 23.3441, lng: 85.3096 },
  '21': { label: 'Bhubaneswar, Odisha', lat: 20.2961, lng: 85.8245 },
  '22': { label: 'Raipur, Chhattisgarh', lat: 21.2514, lng: 81.6296 },
  '23': { label: 'Indore, MP', lat: 22.7196, lng: 75.8577 },
  '24': { label: 'Ahmedabad, Gujarat', lat: 23.0225, lng: 72.5714 },
  '26': { label: 'Daman & Silvassa', lat: 20.3974, lng: 72.8328 },
  '27': { label: 'Mumbai, Maharashtra', lat: 19.076, lng: 72.8777 },
  '29': { label: 'Bengaluru, Karnataka', lat: 12.9716, lng: 77.5946 },
  '30': { label: 'Panaji, Goa', lat: 15.4909, lng: 73.8278 },
  '31': { label: 'Kavaratti, Lakshadweep', lat: 10.5593, lng: 72.6358 },
  '32': { label: 'Kochi, Kerala', lat: 9.9312, lng: 76.2673 },
  '33': { label: 'Chennai, Tamil Nadu', lat: 13.0827, lng: 80.2707 },
  '34': { label: 'Puducherry', lat: 11.9416, lng: 79.8083 },
  '35': { label: 'Port Blair, A&N', lat: 11.6234, lng: 92.7265 },
  '36': { label: 'Hyderabad, Telangana', lat: 17.385, lng: 78.4867 },
  '37': { label: 'Vijayawada, AP', lat: 16.5062, lng: 80.648 },
  '38': { label: 'Leh, Ladakh', lat: 34.1526, lng: 77.5771 },
};

// Major Indian PIN 3-digit postal hubs for high-accuracy city-to-city E-Way distance
const PIN3_HUBS: Record<string, GeoPoint> = {
  '110': { label: 'New Delhi', lat: 28.6139, lng: 77.209 },
  '121': { label: 'Faridabad', lat: 28.4089, lng: 77.3178 },
  '122': { label: 'Gurugram', lat: 28.4595, lng: 77.0266 },
  '124': { label: 'Rohtak', lat: 28.8955, lng: 76.6066 },
  '134': { label: 'Ambala / Panchkula', lat: 30.3782, lng: 76.7767 },
  '141': { label: 'Ludhiana', lat: 30.901, lng: 75.8573 },
  '143': { label: 'Amritsar', lat: 31.634, lng: 74.8723 },
  '144': { label: 'Jalandhar', lat: 31.326, lng: 75.5762 },
  '160': { label: 'Chandigarh', lat: 30.7333, lng: 76.7794 },
  '171': { label: 'Shimla', lat: 31.1048, lng: 77.1734 },
  '180': { label: 'Jammu', lat: 32.7266, lng: 74.857 },
  '190': { label: 'Srinagar', lat: 34.0837, lng: 74.7973 },
  '201': { label: 'Noida / Ghaziabad', lat: 28.5355, lng: 77.391 },
  '208': { label: 'Kanpur', lat: 26.4499, lng: 80.3319 },
  '221': { label: 'Varanasi', lat: 25.3176, lng: 82.9739 },
  '226': { label: 'Lucknow', lat: 26.8467, lng: 80.9462 },
  '248': { label: 'Dehradun', lat: 30.3165, lng: 78.0322 },
  '282': { label: 'Agra', lat: 27.1767, lng: 78.0081 },
  '302': { label: 'Jaipur', lat: 26.9124, lng: 75.7873 },
  '305': { label: 'Ajmer', lat: 26.4499, lng: 74.6399 },
  '313': { label: 'Udaipur', lat: 24.5854, lng: 73.7125 },
  '324': { label: 'Kota', lat: 25.2138, lng: 75.8648 },
  '342': { label: 'Jodhpur', lat: 26.2389, lng: 73.0243 },
  '360': { label: 'Rajkot', lat: 22.3039, lng: 70.8022 },
  '380': { label: 'Ahmedabad', lat: 23.0225, lng: 72.5714 },
  '382': { label: 'Gandhinagar', lat: 23.2156, lng: 72.6369 },
  '390': { label: 'Vadodara', lat: 22.3072, lng: 73.1812 },
  '395': { label: 'Surat', lat: 21.1702, lng: 72.8311 },
  '400': { label: 'Mumbai', lat: 19.076, lng: 72.8777 },
  '401': { label: 'Thane / Vasai', lat: 19.2183, lng: 72.9781 },
  '403': { label: 'Goa', lat: 15.4909, lng: 73.8278 },
  '410': { label: 'Navi Mumbai / Raigad', lat: 18.9894, lng: 73.1175 },
  '411': { label: 'Pune', lat: 18.5204, lng: 73.8567 },
  '422': { label: 'Nashik', lat: 19.9975, lng: 73.7898 },
  '431': { label: 'Chh. Sambhajinagar', lat: 19.8762, lng: 75.3433 },
  '440': { label: 'Nagpur', lat: 21.1458, lng: 79.0882 },
  '452': { label: 'Indore', lat: 22.7196, lng: 75.8577 },
  '462': { label: 'Bhopal', lat: 23.2599, lng: 77.4126 },
  '474': { label: 'Gwalior', lat: 26.2183, lng: 78.1828 },
  '482': { label: 'Jabalpur', lat: 23.1815, lng: 79.9864 },
  '492': { label: 'Raipur', lat: 21.2514, lng: 81.6296 },
  '500': { label: 'Hyderabad', lat: 17.385, lng: 78.4867 },
  '506': { label: 'Warangal', lat: 17.9689, lng: 79.5941 },
  '520': { label: 'Vijayawada', lat: 16.5062, lng: 80.648 },
  '522': { label: 'Guntur', lat: 16.3067, lng: 80.4365 },
  '530': { label: 'Visakhapatnam', lat: 17.6868, lng: 83.2185 },
  '560': { label: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
  '570': { label: 'Mysuru', lat: 12.2958, lng: 76.6394 },
  '575': { label: 'Mangaluru', lat: 12.9141, lng: 74.856 },
  '580': { label: 'Hubballi-Dharwad', lat: 15.3647, lng: 75.124 },
  '590': { label: 'Belagavi', lat: 15.8497, lng: 74.4977 },
  '600': { label: 'Chennai', lat: 13.0827, lng: 80.2707 },
  '605': { label: 'Puducherry', lat: 11.9416, lng: 79.8083 },
  '620': { label: 'Tiruchirappalli', lat: 10.7905, lng: 78.7047 },
  '625': { label: 'Madurai', lat: 9.9252, lng: 78.1198 },
  '636': { label: 'Salem', lat: 11.6643, lng: 78.146 },
  '641': { label: 'Coimbatore', lat: 11.0168, lng: 76.9558 },
  '673': { label: 'Kozhikode', lat: 11.2588, lng: 75.7804 },
  '682': { label: 'Kochi', lat: 9.9312, lng: 76.2673 },
  '695': { label: 'Thiruvananthapuram', lat: 8.5241, lng: 76.9366 },
  '700': { label: 'Kolkata', lat: 22.5726, lng: 88.3639 },
  '711': { label: 'Howrah', lat: 22.5958, lng: 88.2636 },
  '713': { label: 'Durgapur / Asansol', lat: 23.5204, lng: 87.3119 },
  '734': { label: 'Siliguri', lat: 26.7271, lng: 88.3953 },
  '751': { label: 'Bhubaneswar', lat: 20.2961, lng: 85.8245 },
  '753': { label: 'Cuttack', lat: 20.4625, lng: 85.883 },
  '769': { label: 'Rourkela', lat: 22.2604, lng: 84.8536 },
  '781': { label: 'Guwahati', lat: 26.1445, lng: 91.7362 },
  '800': { label: 'Patna', lat: 25.5941, lng: 85.1376 },
  '826': { label: 'Dhanbad', lat: 23.7957, lng: 86.4304 },
  '831': { label: 'Jamshedpur', lat: 22.8046, lng: 86.2029 },
  '834': { label: 'Ranchi', lat: 23.3441, lng: 85.3096 },
};

// 2-digit Indian Postal Sub-Region fallback -> GST State Code
const PIN2_TO_STATE: Record<string, string> = {
  '11': '07', '12': '06', '13': '06', '14': '03', '15': '03', '16': '04',
  '17': '02', '18': '01', '19': '01',
  '20': '09', '21': '09', '22': '09', '23': '09', '24': '05', '25': '09', '26': '05', '27': '09', '28': '09',
  '30': '08', '31': '08', '32': '08', '33': '08', '34': '08',
  '36': '24', '37': '24', '38': '24', '39': '24',
  '40': '27', '41': '27', '42': '27', '43': '27', '44': '27',
  '45': '23', '46': '23', '47': '23', '48': '23', '49': '22',
  '50': '36', '51': '37', '52': '37', '53': '37',
  '56': '29', '57': '29', '58': '29', '59': '29',
  '60': '33', '61': '33', '62': '33', '63': '33', '64': '33',
  '67': '32', '68': '32', '69': '32',
  '70': '19', '71': '19', '72': '19', '73': '19', '74': '19',
  '75': '21', '76': '21', '77': '21', '78': '18', '79': '17',
  '80': '10', '81': '10', '82': '20', '83': '20', '84': '10', '85': '10',
};

export function extractIndianPincode(text?: string | null): string {
  if (!text) return '';
  const match = text.match(/\b([1-8]\d{5})\b/);
  return match ? match[1] : '';
}

export function validateIndianPincode(pin: string): boolean {
  return /^[1-8]\d{5}$/.test(pin.trim());
}

export function getDefaultPincodeForState(stateCode?: string | null): string {
  const code = (stateCode || '').trim().padStart(2, '0');
  const map: Record<string, string> = {
    '01': '190001', '02': '171001', '03': '141001', '04': '160017', '05': '248001',
    '06': '122001', '07': '110001', '08': '302001', '09': '226001', '10': '800001',
    '11': '737101', '12': '791111', '13': '797001', '14': '795001', '15': '796001',
    '16': '799001', '17': '793001', '18': '781001', '19': '700001', '20': '834001',
    '21': '751001', '22': '492001', '23': '452001', '24': '380001', '26': '396210',
    '27': '400001', '29': '560001', '30': '403001', '31': '682555', '32': '682001',
    '33': '600001', '34': '605001', '35': '744101', '36': '500001', '37': '520001',
    '38': '194101',
  };
  return map[code] || '560001';
}

function resolvePoint(pin: string, stateCode?: string): { point: GeoPoint; method: 'pincode_hub' | 'postal_circle' | 'state_capital' } {
  const cleanPin = pin.trim();
  if (validateIndianPincode(cleanPin)) {
    const p3 = cleanPin.slice(0, 3);
    if (PIN3_HUBS[p3]) {
      return { point: PIN3_HUBS[p3], method: 'pincode_hub' };
    }
    const p2 = cleanPin.slice(0, 2);
    const stFromPin = PIN2_TO_STATE[p2];
    if (stFromPin && STATE_COORDS[stFromPin]) {
      return { point: STATE_COORDS[stFromPin], method: 'postal_circle' };
    }
  }
  const normalizedState = (stateCode || '').trim().padStart(2, '0');
  if (STATE_COORDS[normalizedState]) {
    return { point: STATE_COORDS[normalizedState], method: 'state_capital' };
  }
  const stObj = getStateByCode(normalizedState);
  return {
    point: { label: stObj?.name || 'India Hub', lat: 21.1458, lng: 79.0882 },
    method: 'state_capital',
  };
}

function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export interface EwayDistanceResult {
  distanceKm: number;
  fromPin: string;
  toPin: string;
  fromLabel: string;
  toLabel: string;
  method: 'same_pincode' | 'intra_hub' | 'pincode_hub' | 'postal_circle' | 'state_capital';
  validDays: number;
  kmPerDayRule: number;
  estimatedTransitHours: number;
}

export function calculateEwayValidityDays(
  distanceKm: number,
  vehicleType: 'Regular' | 'ODC' = 'Regular',
): { validDays: number; kmPerDayRule: number } {
  const kmPerDayRule = vehicleType === 'ODC' ? 20 : 200;
  const safeKm = Math.max(1, Math.round(distanceKm));
  return {
    validDays: Math.max(1, Math.ceil(safeKm / kmPerDayRule)),
    kmPerDayRule,
  };
}

export function calculatePinDistanceKm(params: {
  fromPincode: string;
  toPincode: string;
  fromStateCode?: string;
  toStateCode?: string;
  vehicleType?: 'Regular' | 'ODC';
}): EwayDistanceResult {
  const fromPin = params.fromPincode.trim();
  const toPin = params.toPincode.trim();
  const fromResolved = resolvePoint(fromPin, params.fromStateCode);
  const toResolved = resolvePoint(toPin, params.toStateCode);
  const vehicleType = params.vehicleType || 'Regular';

  let distanceKm = 0;
  let method: EwayDistanceResult['method'] = fromResolved.method;

  if (validateIndianPincode(fromPin) && validateIndianPincode(toPin) && fromPin === toPin) {
    distanceKm = 5;
    method = 'same_pincode';
  } else if (
    validateIndianPincode(fromPin) &&
    validateIndianPincode(toPin) &&
    fromPin.slice(0, 3) === toPin.slice(0, 3)
  ) {
    // Same urban PIN cluster: deterministic intra-city spread based on PIN delta
    const pinDelta = Math.abs(Number(fromPin.slice(3)) - Number(toPin.slice(3)));
    distanceKm = Math.min(45, Math.max(12, Math.round(12 + (pinDelta % 33))));
    method = 'intra_hub';
  } else {
    const straightKm = haversineKm(fromResolved.point, toResolved.point);
    // Indian highway road-circuity multiplier (~1.24x)
    const roadKm = Math.round(straightKm * 1.24);
    distanceKm = Math.max(25, roadKm);
    if (fromResolved.method === 'state_capital' || toResolved.method === 'state_capital') {
      method = 'state_capital';
    } else if (fromResolved.method === 'postal_circle' || toResolved.method === 'postal_circle') {
      method = 'postal_circle';
    } else {
      method = 'pincode_hub';
    }
  }

  const { validDays, kmPerDayRule } = calculateEwayValidityDays(distanceKm, vehicleType);
  const estimatedTransitHours = Math.max(1, Math.round(distanceKm / 45));

  return {
    distanceKm,
    fromPin,
    toPin,
    fromLabel: fromPin ? `${fromResolved.point.label} (${fromPin})` : fromResolved.point.label,
    toLabel: toPin ? `${toResolved.point.label} (${toPin})` : toResolved.point.label,
    method,
    validDays,
    kmPerDayRule,
    estimatedTransitHours,
  };
}

export function validateIndianVehicleNo(vehicleNo: string): boolean {
  const clean = vehicleNo.replace(/[\s-]/g, '').toUpperCase();
  // Standard Indian registration e.g. KA01MX8421, MH12AB1234, DL01C1234, BH series 22BH1234AA
  return /^([A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{1,4}|[0-9]{2}BH[0-9]{4}[A-Z]{1,2})$/.test(clean);
}
