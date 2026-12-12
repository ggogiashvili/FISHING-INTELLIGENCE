import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type Lang = 'en' | 'ka';
type Dict = Record<string, string>;

const en: Dict = {
  'brand.sub': 'Georgia · Fishing forecast map',
  'search.ph': 'Search lake, river, region, village…',
  'species.all': 'All species',
  'btn.filters': 'Filters', 'btn.heatmap': 'Heatmap', 'btn.nearMe': 'Near me', 'btn.layers': 'Layers',
  'layer.slipway': 'Boat ramps', 'layer.fishing_spot': 'OSM fishing spots', 'layer.protected': 'Protected areas',
  'osm.slipway': 'Boat ramp', 'osm.fishing_spot': 'Fishing spot', 'osm.protected_area': 'Protected area',
  'f.water': 'Water', 'f.minScore': 'Min score {n}', 'f.technique': 'Technique', 'f.any': 'Any', 'f.access': 'Access',
  'f.easyOnly': 'Easy only', 'f.easyModerate': 'Easy or moderate', 'f.facilities': 'Facilities & weather',
  'f.boat': 'Boat launch', 'f.parking': 'Parking', 'f.noRain': 'No rain now', 'f.calm': 'Wind ≤ 6 m/s',
  'f.within': 'Within {km} km', 'f.reset': 'Reset filters',
  'list.count': '{n} locations', 'list.none': 'No locations match these filters.', 'list.favorites': 'Favorites only',
  'err.backend': 'Backend unavailable: {e}', 'err.geo': 'Geolocation not supported',
  'legend.note': 'Fishing Score — relative suitability, not a probability',
  'compare.n': 'Compare ({n})', 'compare.add': '+ Compare', 'compare.on': '✓ Comparing',
  'status.noData': 'no data', 'status.title': 'Data sources & pipeline',
  'wt.river': 'River', 'wt.lake': 'Lake', 'wt.reservoir': 'Reservoir', 'wt.pond': 'Pond', 'wt.mountain_lake': 'Mountain lake',
  'tl.recent': 'Recent (analysis)', 'tl.now': 'Now — nowcast', 'tl.forecast': 'Forecast-based prediction',
  'tl.medium': 'Medium-range forecast — lower confidence', 'tl.back': 'Back to now',
  'tl.reliability': 'Beyond 72 h: medium-range forecast, lower reliability', 'tl.play': 'Play', 'tl.pause': 'Pause', 'tl.time': 'Forecast time',
  'tab.now': 'Now', 'tab.forecast': 'Forecast', 'tab.species': 'Species', 'tab.analytics': 'Analytics', 'tab.report': 'Report catch',
  'p.kmAway': '{km} km away', 'p.loading': 'Calculating conditions…', 'p.close': 'Close',
  'p.score': 'Fishing Score', 'p.confidence': 'Confidence', 'p.probability': 'Catch probability', 'p.notCalibrated': 'Not calibrated',
  'p.mostActive': 'Most active', 'p.recommendation': 'Recommendation', 'p.bait': 'Bait', 'p.technique': 'Technique', 'p.tackle': 'Tackle',
  'p.tomorrow': 'Tomorrow: {x}', 'p.raising': 'Raising the score', 'p.lowering': 'Lowering the score',
  'p.noPositive': 'No strong positive factors right now', 'p.noNegative': 'No significant negatives',
  'p.weather': 'Weather', 'p.conditions': 'Conditions', 'p.air': 'Air', 'p.pressure': 'Pressure', 'p.wind': 'Wind',
  'p.gusts': 'gusts {g} m/s', 'p.cloud': 'Cloud', 'p.humidity': 'Humidity', 'p.rainNow': 'Rain now', 'p.rain2472': 'Rain 24h / 72h',
  'p.qualityFlag': 'Data quality flag: {q}', 'p.water': 'Water', 'p.modeled': 'modeled', 'p.waterTemp': 'Water temp',
  'p.estimated': 'estimated, not measured', 'p.ice': 'Ice', 'p.likely': 'Likely', 'p.no': 'No', 'p.yes': 'Yes',
  'p.turbidity': 'Turbidity index', 'p.turbidityScale': '0 clear · 1 very turbid', 'p.discharge': 'Discharge',
  'p.vsMedian': '{p}% vs 60-day median', 'p.dischargeLine': 'Discharge: {src}, retrieved {ago}.',
  'p.sunMoon': 'Sun & moon', 'p.computed': 'computed', 'p.sunrise': 'Sunrise', 'p.sunset': 'Sunset', 'p.moon': 'Moon',
  'p.lit': '{p}% lit', 'p.moonRiseSet': 'Moonrise / set',
  'p.location': 'Location', 'p.coordinates': 'Coordinates', 'p.coordVerified': 'verified with OpenStreetMap',
  'p.coordApprox': 'approximate — pending verification', 'p.elevation': 'Elevation', 'p.access': 'Access',
  'p.roadWalk': '{road} road · ~{min} min walk', 'p.parking': 'Parking', 'p.parkingNo': 'No / roadside', 'p.boatLaunch': 'Boat launch',
  'p.facilities': 'Facilities', 'p.noneKnown': 'None known', 'p.directions': 'Directions ({x})',
  'p.footer': 'Model {v} · prediction {p} · weather {s} {w}', 'p.stale': 'data stale',
  'ago.now': 'just now', 'ago.min': '{n} min ago', 'ago.h': '{n} h ago', 'ago.d': '{n} d ago', 'ago.never': 'never',
  'wx.thunder': 'Thunderstorm', 'wx.showers': 'Showers', 'wx.snow': 'Snow', 'wx.rain': 'Rain', 'wx.drizzle': 'Drizzle', 'wx.fog': 'Fog',
  'wx.overcast': 'Overcast', 'wx.partly': 'Partly cloudy', 'wx.mostlyClear': 'Mostly clear', 'wx.clear': 'Clear',
  'dir': 'N,NE,E,SE,S,SW,W,NW',
  'fc.live': 'Live (48 h)', 'fc.7': '7 days', 'fc.16': '16 days', 'fc.hourly': 'Hourly Fishing Score', 'fc.prediction': 'forecast-based prediction',
  'fc.uncertainty': 'uncertainty', 'fc.rain': 'rain mm', 'fc.now': 'now',
  'fc.bandNote': 'The shaded band widens as confidence drops. Hours before “now” use analysis data; later hours are model predictions from weather forecasts.',
  'fc.airWater': 'Air vs. modeled water temperature', 'fc.airC': 'air °C', 'fc.waterC': 'water °C (modeled)',
  'fc.daily': 'Daily best & average score', 'fc.forecast': 'forecast', 'fc.bestHour': 'best hour', 'fc.dailyMean': 'daily mean',
  'fc.confPct': 'confidence %', 'fc.bestDay': 'best day', 'fc.dayLine': '{tmin}…{tmax}°C · rain {p} mm · wind ≤{w} m/s · {basis}',
  'fc.remaining': ' · remaining hours', 'fc.extendedWarn': 'Days 8–16 rely on extended-range weather forecasts and are indicative only.',
  'sp.presence': 'Presence: {e} · relative abundance {a}%', 'ev.literature': 'documented', 'ev.assumed': 'assumed',
  'ev.verified': 'verified', 'ev.community': 'community reports',
  'sp.activityNow': 'Activity now', 'sp.preferredWater': 'Preferred water', 'sp.bestToday': 'Best hours today', 'sp.reports': 'Reports',
  'sp.repSuccess': '{s}/{n} successful', 'sp.noneYet': 'none yet',
  'sp.monthsNote': 'Bars: seasonal activity prior · dots: mean daily best score from the 1-year model hindcast · striped: spawning months.',
  'sp.baitNow': 'Bait now', 'sp.hooks': 'Hooks & tackle', 'sp.feeding': 'Feeding:', 'sp.timing': 'Timing:',
  'sp.limiting': 'Limiting now: {x}', 'sp.otherTech': 'Other techniques: {x}', 'sp.prior': 'prior', 'sp.hindcast': 'hindcast', 'sp.spawning': 'spawning',
  'sp.disclaimer': 'Species lists are a starter dataset: “documented” species are widely reported for this water; others are assumed from basin and habitat and will be confirmed by verified catch reports.',
  'sp.photos': 'Photos: Wikipedia (see the linked page for author and license).',
  'months': 'J,F,M,A,M,J,J,A,S,O,N,D',
  'an.loading': 'Loading history…', 'an.none': 'No history yet — the hindcast job runs shortly after the server starts.',
  'an.monthly': 'Monthly', 'an.yearly': 'Yearly', 'an.csv': 'Download CSV', 'an.avg': 'Avg score', 'an.dailyMean': 'daily mean',
  'an.vsPrev': 'vs prev. month', 'an.vsLY': 'vs last year', 'an.sameMonth': 'same month', 'an.notEnough': 'not enough history',
  'an.noData': 'no data', 'an.air': 'Air temp', 'an.rain': '{p} mm rain', 'an.dailyBest': 'Daily best score', 'an.hindcast': 'hindcast',
  'an.barsNote': 'Solid bars: hindcast · faded bars: forecast · line: daily mean.', 'an.best': 'Best dates', 'an.worst': 'Worst dates',
  'an.peak': 'peak ~{h}', 'an.spMonth': 'Species activity this month', 'an.monthlyAvg': 'Monthly average score',
  'an.hindFc': 'hindcast + forecast', 'an.avgDailyBest': 'avg daily best', 'an.bestMonths': 'Best months: {m}.',
  'an.spByMonth': 'Species activity by month', 'an.weather': 'Weather influence', 'an.avgScore': 'avg score',
  'an.yoy': 'Year-over-year comparison becomes available once more than 12 months of history are stored.',
  'rp.title': 'Report a fishing trip',
  'rp.note': 'Blank trips matter as much as catches: both are needed to calibrate a real catch probability. Reports are stored with the score that was shown at that time.',
  'rp.when': 'When did you fish?', 'rp.duration': 'Duration (minutes)', 'rp.caught': 'Caught fish', 'rp.noCatch': 'No catch',
  'rp.spCaught': 'Species caught', 'rp.spTarget': 'Target species', 'rp.notSure': 'Not sure', 'rp.howMany': 'How many?',
  'rp.bait': 'Bait / lure', 'rp.baitPh': 'e.g. sweetcorn, spinner #2', 'rp.notes': 'Notes', 'rp.notesPh': 'Water clarity, depth, where on the shore…',
  'rp.submit': 'Submit report', 'rp.sending': 'Sending…',
  'rp.trust': 'Signed-in reporters build a track record: after 10 verified reports, their reports count immediately.',
  'cmp.title': 'Compare locations', 'cmp.hint': 'Add at least two locations with “+ Compare” in a location panel.',
  'cmp.location': 'Location', 'cmp.type': 'Type', 'cmp.remove': 'remove',
  'cmp.note': 'Daily best-hour Fishing Score from the latest forecast run. Highlighted: each location’s best day.',
  'st.sources': 'Sources', 'st.source': 'Source', 'st.domain': 'Domain', 'st.status': 'Status', 'st.lastSuccess': 'Last success', 'st.license': 'License',
  'st.metNote': 'MET Norway is a fallback and is only called when Open-Meteo fails, so “unknown” is expected while the primary is healthy.',
  'st.jobs': 'Jobs', 'st.job': 'Job', 'st.finished': 'Finished', 'st.detail': 'Detail', 'st.db': 'Database',
  'st.server': 'Model {m} · server time {t} · {n} live client(s)', 'loading': 'Loading…',
  'au.signIn': 'Sign in', 'au.register': 'Create account', 'au.email': 'Email', 'au.password': 'Password', 'au.name': 'Display name',
  'au.pwHint': 'At least 8 characters', 'au.toRegister': 'No account? Create one', 'au.toLogin': 'Already registered? Sign in',
  'au.signOut': 'Sign out', 'au.privacy': 'We store your email only to sign you in. No marketing.',
  'au.err.invalid_credentials': 'Wrong email or password', 'au.err.email_taken': 'This email is already registered',
  'au.err.weak_password': 'Password must be at least 8 characters', 'au.err.invalid_email': 'Enter a valid email',
  'au.err.invalid_name': 'Name must be 2–40 characters', 'au.err.too_many_attempts': 'Too many attempts — try again later',
  'ac.title': 'My account', 'ac.favorites': 'Favorites', 'ac.alerts': 'Alerts', 'ac.reports': 'My reports', 'ac.notifications': 'Notifications',
  'ac.noFav': 'No favorites yet — tap ☆ on a location.', 'ac.noAlerts': 'No alerts yet. Create one from a location panel.',
  'ac.noReports': 'You have not submitted any reports yet.', 'ac.noNotif': 'No notifications.', 'ac.markRead': 'Mark all as read',
  'ac.role': 'Role: {r}', 'role.user': 'Angler', 'role.trusted': 'Trusted reporter', 'role.moderator': 'Moderator', 'role.admin': 'Administrator',
  'rs.pending': 'pending', 'rs.verified': 'verified', 'rs.rejected': 'rejected', 'ac.anySpecies': 'any species', 'ac.delete': 'delete',
  'fav.add': 'Add to favorites', 'fav.remove': 'Remove from favorites', 'fav.signIn': 'Sign in to save favorites and alerts',
  'al.title': 'Score alert', 'al.when': 'Notify me when the score reaches', 'al.create': 'Notify me',
  'al.saved': 'Alert saved. You will be notified in the app (checked every 15 min, at most once per 12 h).',
  'mod.title': 'Moderation', 'mod.pending': 'Pending', 'mod.verified': 'Verified', 'mod.rejected': 'Rejected',
  'mod.verify': 'Verify', 'mod.reject': 'Reject', 'mod.anonymous': 'anonymous', 'mod.track': '{v} verified · {r} rejected',
  'mod.scoreThen': 'score then: {s}', 'mod.empty': 'Queue is empty.', 'mod.users': 'Users', 'mod.osm': 'Run OSM import',
  'mod.osmRunning': 'Importing from OpenStreetMap… (can take a few minutes)', 'mod.caught': 'caught', 'mod.blank': 'no catch',
  'mod.promoted': 'Reporter promoted to trusted.', 'mod.reports': 'Reports',
  'as.open': 'Ask the assistant', 'as.title': 'Fishing assistant', 'as.subtitle': 'Answers from live platform data',
  'as.intro': 'Ask where and when to fish, which species are active, what bait to use, or compare places. Answers come from the platform’s forecasts and data, with their confidence.',
  'as.placeholder': 'Ask about fishing in Georgia…', 'as.send': 'Send', 'as.new': 'New chat', 'as.thinking': 'Checking the data…',
  'as.failed': 'Connection lost. Please try again.',
  'as.notConfigured': 'The assistant is not connected to Claude on this server yet (no Anthropic credentials found).',
  'as.shareLocation': 'Share my map location with the assistant', 'as.noLocation': 'Tip: press “Near me” on the map for distance-based answers.',
  'as.disclaimer': 'AI assistant ({model}) — can make mistakes; check safety and local rules',
  'lang.switch': 'ქართული',
};

const ka: Dict = {
  'brand.sub': 'საქართველო · თევზაობის პროგნოზის რუკა',
  'search.ph': 'ძებნა: ტბა, მდინარე, რეგიონი, სოფელი…',
  'species.all': 'ყველა სახეობა',
  'btn.filters': 'ფილტრები', 'btn.heatmap': 'სითბური რუკა', 'btn.nearMe': 'ჩემთან ახლოს', 'btn.layers': 'ფენები',
  'layer.slipway': 'ნავის ჩასაშვებები', 'layer.fishing_spot': 'თევზაობის ადგილები (OSM)', 'layer.protected': 'დაცული ტერიტორიები',
  'osm.slipway': 'ნავის ჩასაშვები', 'osm.fishing_spot': 'თევზაობის ადგილი', 'osm.protected_area': 'დაცული ტერიტორია',
  'f.water': 'წყალსატევი', 'f.minScore': 'მინ. ქულა {n}', 'f.technique': 'ტექნიკა', 'f.any': 'ნებისმიერი', 'f.access': 'მისადგომობა',
  'f.easyOnly': 'მხოლოდ მარტივი', 'f.easyModerate': 'მარტივი ან საშუალო', 'f.facilities': 'ინფრასტრუქტურა და ამინდი',
  'f.boat': 'ნავის ჩასაშვები', 'f.parking': 'პარკინგი', 'f.noRain': 'ახლა არ წვიმს', 'f.calm': 'ქარი ≤ 6 მ/წმ',
  'f.within': '{km} კმ-ის რადიუსში', 'f.reset': 'ფილტრების გასუფთავება',
  'list.count': '{n} ადგილი', 'list.none': 'ფილტრებს არცერთი ადგილი არ შეესაბამება.', 'list.favorites': 'მხოლოდ რჩეულები',
  'err.backend': 'სერვერი მიუწვდომელია: {e}', 'err.geo': 'მდებარეობის განსაზღვრა მხარდაჭერილი არ არის',
  'legend.note': 'თევზაობის ქულა — შედარებითი ხელსაყრელობა და არა ალბათობა',
  'compare.n': 'შედარება ({n})', 'compare.add': '+ შედარება', 'compare.on': '✓ შედარებაშია',
  'status.noData': 'მონაცემები არ არის', 'status.title': 'მონაცემთა წყაროები და განახლება',
  'wt.river': 'მდინარე', 'wt.lake': 'ტბა', 'wt.reservoir': 'წყალსაცავი', 'wt.pond': 'ტბორი', 'wt.mountain_lake': 'მთის ტბა',
  'tl.recent': 'ბოლო საათები (ანალიზი)', 'tl.now': 'ახლა — მიმდინარე შეფასება', 'tl.forecast': 'პროგნოზზე დაფუძნებული შეფასება',
  'tl.medium': 'საშუალოვადიანი პროგნოზი — დაბალი სანდოობა', 'tl.back': 'ახლანდელ დროზე დაბრუნება',
  'tl.reliability': '72 საათის შემდეგ: საშუალოვადიანი პროგნოზი, დაბალი სანდოობა', 'tl.play': 'დაკვრა', 'tl.pause': 'პაუზა', 'tl.time': 'პროგნოზის დრო',
  'tab.now': 'ახლა', 'tab.forecast': 'პროგნოზი', 'tab.species': 'სახეობები', 'tab.analytics': 'ანალიტიკა', 'tab.report': 'ანგარიში',
  'p.kmAway': '{km} კმ-ში', 'p.loading': 'პირობების გამოთვლა…', 'p.close': 'დახურვა',
  'p.score': 'თევზაობის ქულა', 'p.confidence': 'სანდოობა', 'p.probability': 'დაჭერის ალბათობა', 'p.notCalibrated': 'არ არის დაკალიბრებული',
  'p.mostActive': 'ყველაზე აქტიური', 'p.recommendation': 'რეკომენდაცია', 'p.bait': 'სატყუარა', 'p.technique': 'ტექნიკა', 'p.tackle': 'აღჭურვილობა',
  'p.tomorrow': 'ხვალ: {x}', 'p.raising': 'ქულას ზრდის', 'p.lowering': 'ქულას ამცირებს',
  'p.noPositive': 'ამჟამად ძლიერი დადებითი ფაქტორი არ არის', 'p.noNegative': 'მნიშვნელოვანი უარყოფითი ფაქტორი არ არის',
  'p.weather': 'ამინდი', 'p.conditions': 'პირობები', 'p.air': 'ჰაერი', 'p.pressure': 'წნევა', 'p.wind': 'ქარი',
  'p.gusts': 'შემოტევები {g} მ/წმ', 'p.cloud': 'ღრუბლიანობა', 'p.humidity': 'ტენიანობა', 'p.rainNow': 'წვიმა ახლა', 'p.rain2472': 'წვიმა 24 / 72 სთ',
  'p.qualityFlag': 'მონაცემთა ხარისხის ნიშანი: {q}', 'p.water': 'წყალი', 'p.modeled': 'მოდელირებული', 'p.waterTemp': 'წყლის ტემპერატურა',
  'p.estimated': 'შეფასებული, არა გაზომილი', 'p.ice': 'ყინული', 'p.likely': 'სავარაუდოა', 'p.no': 'არა', 'p.yes': 'კი',
  'p.turbidity': 'სიმღვრივის ინდექსი', 'p.turbidityScale': '0 გამჭვირვალე · 1 ძალიან მღვრიე', 'p.discharge': 'წყლის ხარჯი',
  'p.vsMedian': '{p}% 60-დღიან მედიანასთან', 'p.dischargeLine': 'ხარჯი: {src}, მიღებულია {ago}.',
  'p.sunMoon': 'მზე და მთვარე', 'p.computed': 'გამოთვლილი', 'p.sunrise': 'მზის ამოსვლა', 'p.sunset': 'მზის ჩასვლა', 'p.moon': 'მთვარე',
  'p.lit': '{p}% განათებული', 'p.moonRiseSet': 'მთვარის ამოსვლა / ჩასვლა',
  'p.location': 'ადგილმდებარეობა', 'p.coordinates': 'კოორდინატები', 'p.coordVerified': 'დადასტურებულია OpenStreetMap-ით',
  'p.coordApprox': 'მიახლოებითი — მოწმდება', 'p.elevation': 'სიმაღლე', 'p.access': 'მისადგომობა',
  'p.roadWalk': '{road} გზა · ~{min} წთ ფეხით', 'p.parking': 'პარკინგი', 'p.parkingNo': 'არა / გზისპირას', 'p.boatLaunch': 'ნავის ჩასაშვები',
  'p.facilities': 'ინფრასტრუქტურა', 'p.noneKnown': 'უცნობია', 'p.directions': 'მარშრუტი ({x})',
  'p.footer': 'მოდელი {v} · შეფასება {p} · ამინდი {s} {w}', 'p.stale': 'მონაცემები მოძველებულია',
  'ago.now': 'ახლახან', 'ago.min': '{n} წთ-ის წინ', 'ago.h': '{n} სთ-ის წინ', 'ago.d': '{n} დღის წინ', 'ago.never': 'არასოდეს',
  'wx.thunder': 'ჭექა-ქუხილი', 'wx.showers': 'თავსხმა', 'wx.snow': 'თოვლი', 'wx.rain': 'წვიმა', 'wx.drizzle': 'ჟინჟღილი', 'wx.fog': 'ნისლი',
  'wx.overcast': 'მოღრუბლული', 'wx.partly': 'ნაწილობრივ მოღრუბლული', 'wx.mostlyClear': 'უმეტესად მოწმენდილი', 'wx.clear': 'მოწმენდილი',
  'dir': 'ჩ,ჩა,ა,სა,ს,სდ,დ,ჩდ',
  'fc.live': 'ახლა (48 სთ)', 'fc.7': '7 დღე', 'fc.16': '16 დღე', 'fc.hourly': 'საათობრივი ქულა', 'fc.prediction': 'პროგნოზზე დაფუძნებული',
  'fc.uncertainty': 'განუსაზღვრელობა', 'fc.rain': 'წვიმა მმ', 'fc.now': 'ახლა',
  'fc.bandNote': 'ფერადი ზოლი ფართოვდება სანდოობის კლებასთან ერთად. „ახლამდე“ საათები ეფუძნება ამინდის ანალიზს, შემდეგი საათები — პროგნოზზე დაფუძნებულ შეფასებას.',
  'fc.airWater': 'ჰაერისა და მოდელირებული წყლის ტემპერატურა', 'fc.airC': 'ჰაერი °C', 'fc.waterC': 'წყალი °C (მოდელ.)',
  'fc.daily': 'დღის საუკეთესო და საშუალო ქულა', 'fc.forecast': 'პროგნოზი', 'fc.bestHour': 'საუკეთესო საათი', 'fc.dailyMean': 'დღის საშუალო',
  'fc.confPct': 'სანდოობა %', 'fc.bestDay': 'საუკეთესო დღე', 'fc.dayLine': '{tmin}…{tmax}°C · წვიმა {p} მმ · ქარი ≤{w} მ/წმ · {basis}',
  'fc.remaining': ' · დარჩენილი საათები', 'fc.extendedWarn': '8–16 დღეები ეფუძნება გახანგრძლივებულ პროგნოზს და მხოლოდ საორიენტაციოა.',
  'sp.presence': 'გავრცელება: {e} · შედარებითი სიმრავლე {a}%', 'ev.literature': 'დოკუმენტირებული', 'ev.assumed': 'სავარაუდო',
  'ev.verified': 'დადასტურებული', 'ev.community': 'მეთევზეთა ცნობები',
  'sp.activityNow': 'აქტივობა ახლა', 'sp.preferredWater': 'სასურველი წყალი', 'sp.bestToday': 'დღის საუკეთესო საათები', 'sp.reports': 'ანგარიშები',
  'sp.repSuccess': 'წარმატებული {s}/{n}', 'sp.noneYet': 'ჯერ არ არის',
  'sp.monthsNote': 'სვეტები: სეზონური აქტივობის საწყისი შეფასება · წერტილები: ერთწლიანი რეტროსპექტული შეფასების საშუალო ქულა · დაშტრიხული: ქვირითობის თვეები.',
  'sp.baitNow': 'სატყუარა ახლა', 'sp.hooks': 'ნემსკავი და აღჭურვილობა', 'sp.feeding': 'კვება:', 'sp.timing': 'დრო:',
  'sp.limiting': 'ამჟამად ზღუდავს: {x}', 'sp.otherTech': 'სხვა ტექნიკები: {x}', 'sp.prior': 'საწყისი', 'sp.hindcast': 'რეტროსპექტული', 'sp.spawning': 'ქვირითობა',
  'sp.disclaimer': 'სახეობების სია საწყისი მონაცემებია: „დოკუმენტირებული“ სახეობები ამ წყალსატევისთვის ფართოდაა ცნობილი, დანარჩენები აუზისა და ჰაბიტატის მიხედვით ივარაუდება და დადასტურებული ანგარიშებით დაზუსტდება.',
  'sp.photos': 'ფოტოები: ვიკიპედია (ავტორი და ლიცენზია — მითითებულ გვერდზე).',
  'months': 'ი,თ,მ,ა,მ,ი,ი,ა,ს,ო,ნ,დ',
  'an.loading': 'ისტორიის ჩატვირთვა…', 'an.none': 'ისტორია ჯერ არ არის — რეტროსპექტული შეფასება სერვერის გაშვებიდან მალე შესრულდება.',
  'an.monthly': 'თვიური', 'an.yearly': 'წლიური', 'an.csv': 'CSV-ის ჩამოტვირთვა', 'an.avg': 'საშ. ქულა', 'an.dailyMean': 'დღის საშუალო',
  'an.vsPrev': 'წინა თვესთან', 'an.vsLY': 'შარშანდელთან', 'an.sameMonth': 'იგივე თვე', 'an.notEnough': 'ისტორია არასაკმარისია',
  'an.noData': 'მონაცემი არ არის', 'an.air': 'ჰაერის ტემპ.', 'an.rain': 'წვიმა {p} მმ', 'an.dailyBest': 'დღის საუკეთესო ქულა', 'an.hindcast': 'რეტროსპექტული',
  'an.barsNote': 'მუქი სვეტები: რეტროსპექტული · ღია სვეტები: პროგნოზი · ხაზი: დღის საშუალო.', 'an.best': 'საუკეთესო დღეები', 'an.worst': 'ყველაზე სუსტი დღეები',
  'an.peak': 'პიკი ~{h}', 'an.spMonth': 'სახეობების აქტივობა ამ თვეში', 'an.monthlyAvg': 'თვის საშუალო ქულა',
  'an.hindFc': 'რეტროსპექტული + პროგნოზი', 'an.avgDailyBest': 'დღის საუკეთესოს საშუალო', 'an.bestMonths': 'საუკეთესო თვეები: {m}.',
  'an.spByMonth': 'სახეობების აქტივობა თვეების მიხედვით', 'an.weather': 'ამინდის გავლენა', 'an.avgScore': 'საშ. ქულა',
  'an.yoy': 'წლიური შედარება ხელმისაწვდომი გახდება 12 თვეზე მეტი ისტორიის დაგროვების შემდეგ.',
  'rp.title': 'თევზაობის ანგარიში',
  'rp.note': 'უშედეგო თევზაობაც ისევე მნიშვნელოვანია, როგორც დაჭერილი თევზი: ორივე საჭიროა რეალური ალბათობის დასაკალიბრებლად. ანგარიში ინახება იმ დროს ნაჩვენებ ქულასთან ერთად.',
  'rp.when': 'როდის თევზაობდით?', 'rp.duration': 'ხანგრძლივობა (წუთი)', 'rp.caught': 'დავიჭირე', 'rp.noCatch': 'ვერ დავიჭირე',
  'rp.spCaught': 'დაჭერილი სახეობა', 'rp.spTarget': 'სამიზნე სახეობა', 'rp.notSure': 'არ ვიცი', 'rp.howMany': 'რამდენი?',
  'rp.bait': 'სატყუარა', 'rp.baitPh': 'მაგ.: სიმინდი, ტრიალა ბლესნა #2', 'rp.notes': 'შენიშვნები', 'rp.notesPh': 'წყლის გამჭვირვალობა, სიღრმე, ნაპირის რომელ მონაკვეთზე…',
  'rp.submit': 'გაგზავნა', 'rp.sending': 'იგზავნება…',
  'rp.trust': 'ავტორიზებული მომხმარებლები ნდობას იმსახურებენ: 10 დადასტურებული ანგარიშის შემდეგ მათი ანგარიშები მაშინვე ითვლება.',
  'cmp.title': 'ადგილების შედარება', 'cmp.hint': 'დაამატეთ მინიმუმ ორი ადგილი ღილაკით „+ შედარება“.',
  'cmp.location': 'ადგილი', 'cmp.type': 'ტიპი', 'cmp.remove': 'წაშლა',
  'cmp.note': 'დღის საუკეთესო საათის ქულა უახლესი პროგნოზიდან. გამოყოფილია თითოეული ადგილის საუკეთესო დღე.',
  'st.sources': 'წყაროები', 'st.source': 'წყარო', 'st.domain': 'სფერო', 'st.status': 'სტატუსი', 'st.lastSuccess': 'ბოლო წარმატება', 'st.license': 'ლიცენზია',
  'st.metNote': 'MET Norway სარეზერვო წყაროა და მხოლოდ Open-Meteo-ს გაუმართაობისას გამოიყენება, ამიტომ სტატუსი „unknown“ ნორმალურია.',
  'st.jobs': 'ამოცანები', 'st.job': 'ამოცანა', 'st.finished': 'დასრულდა', 'st.detail': 'დეტალები', 'st.db': 'მონაცემთა ბაზა',
  'st.server': 'მოდელი {m} · სერვერის დრო {t} · {n} აქტიური კლიენტი', 'loading': 'იტვირთება…',
  'au.signIn': 'შესვლა', 'au.register': 'რეგისტრაცია', 'au.email': 'ელფოსტა', 'au.password': 'პაროლი', 'au.name': 'სახელი',
  'au.pwHint': 'მინიმუმ 8 სიმბოლო', 'au.toRegister': 'არ გაქვთ ანგარიში? დარეგისტრირდით', 'au.toLogin': 'უკვე გაქვთ ანგარიში? შედით',
  'au.signOut': 'გასვლა', 'au.privacy': 'ელფოსტას ვინახავთ მხოლოდ ავტორიზაციისთვის. სარეკლამო წერილებს არ ვგზავნით.',
  'au.err.invalid_credentials': 'ელფოსტა ან პაროლი არასწორია', 'au.err.email_taken': 'ეს ელფოსტა უკვე რეგისტრირებულია',
  'au.err.weak_password': 'პაროლი მინიმუმ 8 სიმბოლო უნდა იყოს', 'au.err.invalid_email': 'შეიყვანეთ სწორი ელფოსტა',
  'au.err.invalid_name': 'სახელი 2–40 სიმბოლო უნდა იყოს', 'au.err.too_many_attempts': 'ძალიან ბევრი მცდელობა — სცადეთ მოგვიანებით',
  'ac.title': 'ჩემი ანგარიში', 'ac.favorites': 'რჩეულები', 'ac.alerts': 'შეტყობინებების წესები', 'ac.reports': 'ჩემი ანგარიშები', 'ac.notifications': 'შეტყობინებები',
  'ac.noFav': 'რჩეულები ჯერ არ გაქვთ — დააჭირეთ ☆-ს ადგილის ბარათზე.', 'ac.noAlerts': 'წესები ჯერ არ გაქვთ. შექმენით ადგილის ბარათიდან.',
  'ac.noReports': 'ანგარიში ჯერ არ გაგიგზავნიათ.', 'ac.noNotif': 'შეტყობინებები არ არის.', 'ac.markRead': 'ყველას წაკითხულად მონიშვნა',
  'ac.role': 'როლი: {r}', 'role.user': 'მეთევზე', 'role.trusted': 'სანდო მომხსენებელი', 'role.moderator': 'მოდერატორი', 'role.admin': 'ადმინისტრატორი',
  'rs.pending': 'განხილვაშია', 'rs.verified': 'დადასტურებულია', 'rs.rejected': 'უარყოფილია', 'ac.anySpecies': 'ნებისმიერი სახეობა', 'ac.delete': 'წაშლა',
  'fav.add': 'რჩეულებში დამატება', 'fav.remove': 'რჩეულებიდან წაშლა', 'fav.signIn': 'რჩეულებისა და შეტყობინებებისთვის შედით სისტემაში',
  'al.title': 'ქულის შეტყობინება', 'al.when': 'შემატყობინე, როცა ქულა მიაღწევს', 'al.create': 'შემატყობინე',
  'al.saved': 'წესი შენახულია. შეტყობინებას მიიღებთ აპლიკაციაში (მოწმდება ყოველ 15 წუთში, არაუმეტეს 12 საათში ერთხელ).',
  'mod.title': 'მოდერაცია', 'mod.pending': 'განსახილველი', 'mod.verified': 'დადასტურებული', 'mod.rejected': 'უარყოფილი',
  'mod.verify': 'დადასტურება', 'mod.reject': 'უარყოფა', 'mod.anonymous': 'ანონიმური', 'mod.track': '{v} დადასტურებული · {r} უარყოფილი',
  'mod.scoreThen': 'მაშინდელი ქულა: {s}', 'mod.empty': 'რიგი ცარიელია.', 'mod.users': 'მომხმარებლები', 'mod.osm': 'OSM-ის იმპორტი',
  'mod.osmRunning': 'მიმდინარეობს იმპორტი OpenStreetMap-დან… (შეიძლება რამდენიმე წუთი დასჭირდეს)', 'mod.caught': 'დაიჭირა', 'mod.blank': 'ვერ დაიჭირა',
  'mod.promoted': 'ავტორი სანდო მომხსენებლად დაწინაურდა.', 'mod.reports': 'ანგარიშები',
  'as.open': 'ჰკითხე ასისტენტს', 'as.title': 'თევზაობის ასისტენტი', 'as.subtitle': 'პასუხები პლატფორმის მიმდინარე მონაცემებით',
  'as.intro': 'ჰკითხეთ, სად და როდის ითევზაოთ, რომელი სახეობებია აქტიური, რა სატყუარა გამოიყენოთ, ან შეადარეთ ადგილები. პასუხები ეფუძნება პლატფორმის პროგნოზებსა და მონაცემებს და მიუთითებს მათ სანდოობას.',
  'as.placeholder': 'იკითხეთ საქართველოში თევზაობის შესახებ…', 'as.send': 'გაგზავნა', 'as.new': 'ახალი საუბარი', 'as.thinking': 'მონაცემების შემოწმება…',
  'as.failed': 'კავშირი გაწყდა. სცადეთ ხელახლა.',
  'as.notConfigured': 'ამ სერვერზე ასისტენტი ჯერ არ არის დაკავშირებული Claude-თან (Anthropic-ის მონაცემები ვერ მოიძებნა).',
  'as.shareLocation': 'ჩემი მდებარეობის გაზიარება ასისტენტთან', 'as.noLocation': 'რჩევა: მანძილზე დაფუძნებული პასუხებისთვის რუკაზე დააჭირეთ „ჩემთან ახლოს“.',
  'as.disclaimer': 'AI ასისტენტი ({model}) — შეიძლება შეცდეს; გადაამოწმეთ უსაფრთხოება და ადგილობრივი წესები',
  'lang.switch': 'English',
};

/** Data values that come from the database in English. */
const VALUES_KA: Dict = {
  Tbilisi: 'თბილისი', 'Kvemo Kartli': 'ქვემო ქართლი', 'Mtskheta-Mtianeti': 'მცხეთა-მთიანეთი', 'Shida Kartli': 'შიდა ქართლი',
  'Samtskhe-Javakheti': 'სამცხე-ჯავახეთი', Kakheti: 'კახეთი', Imereti: 'იმერეთი', 'Racha-Lechkhumi & Kvemo Svaneti': 'რაჭა-ლეჩხუმი და ქვემო სვანეთი',
  'Samegrelo-Zemo Svaneti': 'სამეგრელო-ზემო სვანეთი', Adjara: 'აჭარა', Guria: 'გურია',
  parking: 'პარკინგი', cafe: 'კაფე', 'boat rental': 'ნავების გაქირავება', shop: 'მაღაზია', 'walking path': 'სასეირნო ბილიკი',
  guesthouses: 'საოჯახო სასტუმროები', viewpoint: 'ხედის წერტილი',
  paved: 'მოასფალტებული', gravel: 'ხრეშიანი', 'dirt / 4x4': 'გრუნტის / 4x4', 'paved / gravel': 'მოასფალტებული / ხრეშიანი', dirt: 'გრუნტის',
  easy: 'მარტივი', moderate: 'საშუალო', hard: 'რთული',
};

const DICTS: Record<Lang, Dict> = { en, ka };

const initial = (): Lang => {
  const saved = localStorage.getItem('fi_lang');
  if (saved === 'en' || saved === 'ka') return saved;
  return navigator.language?.toLowerCase().startsWith('ka') ? 'ka' : 'en';
};

interface I18n {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, p?: Record<string, string | number>) => string;
  /** Translate a data value (region, facility, road…) that is stored in English. */
  v: (value: string) => string;
  locale: string;
}

const Ctx = createContext<I18n>(null as unknown as I18n);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);
  const setLang = useCallback((l: Lang) => {
    localStorage.setItem('fi_lang', l);
    document.documentElement.lang = l;
    setLangState(l);
  }, []);
  const value = useMemo<I18n>(() => {
    document.documentElement.lang = lang;
    return {
      lang,
      setLang,
      locale: lang === 'ka' ? 'ka-GE' : 'en-GB',
      t: (key, p) => {
        let s = DICTS[lang][key] ?? en[key] ?? key;
        if (p) s = s.replace(/\{(\w+)\}/g, (_, k) => (p[k] === undefined ? '' : String(p[k])));
        return s;
      },
      v: (value) => (lang === 'ka' ? VALUES_KA[value] ?? value : value),
    };
  }, [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);

/** Module-level access for non-React helpers (api client). */
export const currentLang = (): Lang => (document.documentElement.lang === 'ka' ? 'ka' : 'en');
