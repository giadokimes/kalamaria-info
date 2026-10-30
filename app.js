const API_BASE = 'https://kalamaria-info-api.ΤΟ_ΟΝΟΜΑ_ΣΑΣ.workers.dev'; // ΑΛΛΑΞΤΕ μετά το deploy του Worker
let latestIncident = null;
let userLocation = { lat: 40.5816, lng: 22.9517 }; // κέντρο Καλαμαριάς
let workLocation = JSON.parse(localStorage.getItem('workLocation')) || null;

// XSS Protection
function esc(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g, tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag]));
}

function switchTab(tabId, el) {
    document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(nav => nav.classList.remove('active'));
    document.getElementById('view-' + tabId).classList.add('active');
    if (el) el.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function toggleDarkMode() {
    const isDark = document.getElementById('dark-mode-toggle').checked;
    document.body.classList.toggle('dark-mode', isDark);
    localStorage.setItem('darkMode', isDark ? 'enabled' : 'disabled');
}

if (localStorage.getItem('darkMode') === 'enabled') {
    document.body.classList.add('dark-mode');
    const toggle = document.getElementById('dark-mode-toggle');
    if (toggle) toggle.checked = true;
}

function toggleMenu(e) {
    if (e) e.preventDefault();
    document.getElementById('drawer').classList.toggle('hidden');
    document.getElementById('drawer-overlay').classList.toggle('hidden');
}

async function saveWorkAddress() {
    const input = document.getElementById('work-address-input').value;
    const status = document.getElementById('work-address-status');
    if (!input) return;

    status.innerText = 'Αναζήτηση...';
    status.style.color = 'var(--text-muted)';

    try {
        const res = await fetch(`${API_BASE}/api/geocode?q=${encodeURIComponent(input)}`);
        const data = await res.json();
        
        if (data.success) {
            workLocation = { lat: data.lat, lon: data.lon, address: data.address };
            localStorage.setItem('workLocation', JSON.stringify(workLocation));
            status.innerText = 'Αποθηκεύτηκε!';
            status.style.color = '#2ecc71';
            document.getElementById('work-address-input').value = data.address;
            
            document.getElementById('work-route-card').classList.remove('hidden');
            fetchWorkRoute();
        } else {
            status.innerText = 'Δεν βρέθηκε. Δοκιμάστε ξανά.';
            status.style.color = '#e74c3c';
        }
    } catch (e) {
        status.innerText = 'Σφάλμα δικτύου.';
        status.style.color = '#e74c3c';
    }
}

if (workLocation) {
    document.getElementById('work-route-card').classList.remove('hidden');
    document.getElementById('work-address-input').value = workLocation.address || '';
}

async function fetchWorkRoute() {
    if (!workLocation) return;
    const container = document.getElementById('work-route-content');
    try {
        const res = await fetch(`${API_BASE}/api/route-single?startLat=${userLocation.lat}&startLng=${userLocation.lng}&endLat=${workLocation.lat}&endLng=${workLocation.lon}`);
        const data = await res.json();
        if (data.success) {
            container.innerHTML = `
                <div style="font-size: 2.5rem; font-weight: bold; color: var(--primary-color);">${data.time_min}<span style="font-size: 1.2rem; color: var(--text-muted);">'</span></div>
                <div style="font-size: 0.9rem; color: var(--text-muted); margin-top: 5px;">${data.distance_km} χλμ • ${workLocation.address.split(',')[0]}</div>
            `;
        } else { container.innerHTML = '<p class="helper-text">Αδυναμία υπολογισμού.</p>'; }
    } catch (e) { container.innerHTML = '<p class="helper-text">Σφάλμα.</p>'; }
}

async function fetchWeather() {
    const container = document.getElementById('weather-content');
    const timeEl = document.getElementById('weather-time');
    try {
        const res = await fetch(`${API_BASE}/api/weather`);
        const data = await res.json();
        container.innerHTML = `
            <div class="weather-main">
                <div class="temp-large">${data.current.temperature_2m}°C</div>
                <div class="weather-details">
                    <p>Υγρασία: <strong>${data.current.relative_humidity_2m}%</strong></p>
                    <p>Άνεμος: <strong>${data.current.wind_speed_10m} km/h</strong></p>
                </div>
            </div>
        `;
        timeEl.innerText = `Ενημέρωση: ${data.current.time.split('T')[1]}`;
    } catch (e) { container.innerHTML = `<p>Αδυναμία.</p>`; }
}

async function fetchRoutes() {
    const container = document.getElementById('routes-content');
    try {
        const res = await fetch(`${API_BASE}/api/routes?lat=${userLocation.lat}&lng=${userLocation.lng}`);
        const data = await res.json();
        if (data.success) {
            let html = '';
            data.routes.forEach(r => {
                if (!r.error) {
                    html += `<div class="route-item"><div class="route-name">${r.name}</div><div class="route-time">${r.time_min}'</div><div class="route-dist">${r.distance_km} χλμ</div></div>`;
                }
            });
            container.innerHTML = html;
        }
    } catch (e) { container.innerHTML = '<p>Σφάλμα.</p>'; }
}

async function fetchTrafficIncidents() {
    try {
        const res = await fetch(`${API_BASE}/api/traffic/incidents`);
        const data = await res.json();
        if (data.success && data.incidents.length > 0) {
            latestIncident = data.incidents[0]; 
            const banner = document.getElementById('alert-ticker');
            const tickerText = document.getElementById('ticker-text');
            if (banner.classList.contains('hidden')) {
                tickerText.innerHTML = `<strong>ΤΡΟΧΑΙΟ:</strong> <a href="${latestIncident.url}" target="_blank" style="color:white;">${esc(latestIncident.title)}</a>`;
                banner.classList.remove('hidden');
            }
            fetchTraffic(); 
        }
    } catch (e) {}
}

async function fetchTraffic() {
    const container = document.getElementById('traffic-content');
    try {
        const res = await fetch(`${API_BASE}/api/traffic`);
        const data = await res.json();
        if (data.error) { container.innerHTML = `<p style="color: #e74c3c;">Μη διαθέσιμο.</p>`; return; }
        if (data.summary) {
            const { overallLevel, details } = data.summary;
            let statusText = overallLevel === 'high' ? "Αυξημένη κίνηση" : (overallLevel === 'medium' ? "Μέτρια κίνηση" : "Ομαλή ροή");
            let statusColor = overallLevel === 'high' ? "#e74c3c" : (overallLevel === 'medium' ? "#f39c12" : "#2ecc71");
            let detailsHtml = '<div style="margin-top: 10px; display: flex; flex-direction: column; gap: 5px;">';
            details.forEach(d => {
                const col = d.level === 'high' ? '#e74c3c' : (d.level === 'medium' ? '#f39c12' : '#2ecc71');
                detailsHtml += `<div style="display:flex; justify-content:space-between; font-size:0.85rem; border-bottom:1px solid var(--border-color); padding-bottom:3px;"><span>${d.name}</span><span style="color: ${col}; font-weight: bold;">${d.currentSpeed} km/h</span></div>`;
            });
            detailsHtml += '</div>';
            
            let alertHtml = '';
            if (latestIncident) {
                alertHtml = `<div class="traffic-alert"><p>Έκτακτη Ειδοποίηση</p><a href="${latestIncident.url}" target="_blank">${esc(latestIncident.title)}</a><small>${new Date(latestIncident.published_at).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' })}</small></div>`;
            }
            
            container.innerHTML = alertHtml + `<div style="text-align: center; padding: 10px 0;"><h3 style="color: ${statusColor}; font-size: 1.3rem; margin-bottom: 10px;">${statusText}</h3>${detailsHtml}</div>`;
        }
    } catch (e) { container.innerHTML = `<p>Αδυναμία.</p>`; }
}

async function fetchHospitals() {
    const container = document.getElementById('hospitals-content');
    try {
        const res = await fetch(`${API_BASE}/api/hospitals`);
        const data = await res.json();
        if (data.hospitals && data.hospitals.length > 0) {
            let html = '<ul class="eq-list">';
            data.hospitals.forEach(h => {
                const specHtml = h.specialties ? `<div style="margin-top: 8px;"><span class="badge" style="display: inline-block; font-size: 0.7rem;">${Array.isArray(h.specialties) ? h.specialties.join(', ') : h.specialties}</span></div>` : '';
                const phoneHtml = h.phone ? `<br><small>Τηλ: <a href="tel:${h.phone}">${h.phone}</a></small>` : '';
                const mapLink = h.lat && h.lon ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${h.lat},${h.lon}" target="_blank" style="display:inline-block; margin-top:5px; font-size:0.8rem; color:var(--primary-color);">Οδηγίες Χάρτη</a>` : '';
                html += `<li><div class="eq-info"><strong>${h.name}</strong><br><small>${h.address}</small>${phoneHtml}${specHtml}${mapLink}</div></li>`;
            });
            container.innerHTML = html + '</ul>';
        }
    } catch (e) { container.innerHTML = `<p>Αδυναμία.</p>`; }
}

async function fetchAirport() {
    const container = document.getElementById('airport-content');
    try {
        const res = await fetch(`${API_BASE}/api/airport`);
        const data = await res.json();
        
        if (!data.success || (!data.arrivals && !data.departures)) {
            container.innerHTML = '<p>Φόρτωση δεδομένων...</p>'; 
            return;
        }

        let html = '';
        
        const renderFlights = (flights, title) => {
            if (!flights || flights.length === 0) return '';
            let out = `<h3 style="font-size: 0.9rem; color: var(--primary-color); margin-bottom: 10px; margin-top: 10px;">${title}</h3><ul class="eq-list" style="margin-bottom: 15px;">`;
            
            flights.forEach(f => {
                const flightNo = f.fnr || '—';
                const airline = f.alname || f.al || '—';
                const dest = f.apname; 
                
                const destLabel = (title === 'Αφίξεις' ? 'Από' : 'Προς');
                const destHtml = (dest && dest.trim() !== '') ? `<small>${destLabel}: ${dest}</small>` : '';
                
                let timeStr = f.esti || f.sched || '—';
                if (timeStr.includes(' ')) {
                    timeStr = timeStr.split(' ')[1].substring(0, 5);
                }
                
                if (timeStr === '00:00') {
                    timeStr = 'Τώρα';
                }

                const status = f.status || '';
                
                out += `
                <li style="align-items: flex-start;">
                    <div class="eq-info">
                        <strong>${airline} ${flightNo}</strong><br>
                        ${destHtml}
                        ${status ? `<br><small style="color: #e74c3c; font-weight: bold;">${status}</small>` : ''}
                    </div>
                    <div style="text-align:right; padding-left: 10px;">
                        <strong style="color: var(--primary-color); font-size: 1.1rem; white-space: nowrap;">${timeStr}</strong>
                    </div>
                </li>`;
            });
            out += '</ul>';
            return out;
        };

        html += renderFlights(data.arrivals, 'Αφίξεις');
        html += renderFlights(data.departures, 'Αναχωρήσεις');

        if (html === '') html = '<p>Δεν υπάρχουν προγραμματισμένες πτήσεις αυτή τη στιγμή.</p>';
        container.innerHTML = html;

    } catch (e) { 
        container.innerHTML = `<p>Αδυναμία φόρτωσης.</p>`; 
    }
}

async function fetchNews() {
    const container = document.getElementById('news-content');
    try {
        const res = await fetch(`${API_BASE}/api/news`);
        const data = await res.json();
        if (data.items && data.items.length > 0) {
            let html = '<ul class="eq-list" style="gap: 8px;">';
            data.items.slice(0, 4).forEach(item => {
                const dateStr = item.date ? new Date(item.date).toLocaleDateString('el-GR', { day: '2-digit', month: 'short' }) : '';
                html += `<li style="display: block; padding-bottom: 8px;"><div class="eq-info"><a href="${item.link}" target="_blank" style="text-decoration: none; color: var(--primary-color); font-weight: bold; display: block; margin-bottom: 3px; font-size: 0.85rem;">${esc(item.title)}</a><small style="color: var(--text-muted); display: block; font-size: 0.7rem;">${dateStr}</small></div></li>`;
            });
            container.innerHTML = html + '</ul>';
        }
    } catch (e) {}
}

async function findNearbyStops() {
    const container = document.getElementById('transit-content');
    container.innerHTML = '<p>Εντοπισμός θέσης και αναζήτηση αφίξεων...</p>';
    navigator.geolocation.getCurrentPosition(async (pos) => {
        try {
            userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            const res = await fetch(`${API_BASE}/api/oasth/live?lat=${userLocation.lat}&lng=${userLocation.lng}`);
            const data = await res.json();
            
            if (data.success && data.stops.length > 0) {
                let html = '<button onclick="findNearbyStops()" class="primary-btn" style="margin-bottom: 15px;">Ανανέωση</button>';
                
                data.stops.forEach(stop => {
                    const distText = stop.distance ? `(${stop.distance} μ.)` : '';
                    html += `<h3 style="font-size: 0.95rem; color: var(--primary-color); margin: 15px 0 5px 0;">Στάση: ${esc(stop.stopName)} <span style="font-size: 0.75rem; color: var(--text-muted);">${distText}</span></h3>`;
                    
                    if (stop.arrivals.length > 0) {
                        html += '<ul class="eq-list" style="margin-bottom: 10px;">';
                        stop.arrivals.forEach(arr => {
                            const timeText = arr.minutes === 0 ? 'Τώρα' : `${arr.minutes}′`;
                            html += `<li><div class="eq-info"><strong>Γραμμή ${esc(arr.line)}</strong></div><div><span class="eq-mag" style="background-color: ${arr.minutes <= 3 ? '#2ecc71' : (arr.minutes <= 10 ? '#f39c12' : '#0047ab')};">${timeText}</span></div></li>`;
                        });
                        html += '</ul>';
                    } else {
                        html += '<p class="helper-text" style="margin-bottom: 15px;">Δεν υπάρχουν προγραμματισμένα δρομολόγια.</p>';
                    }
                });
                
                container.innerHTML = html;
            } else { 
                container.innerHTML = '<p>Δεν βρέθηκαν κοντινές στάσεις ή τα δεδομένα δεν είναι διαθέσιμα.</p>'; 
            }
        } catch (e) { 
            container.innerHTML = '<p>Σφάλμα κατά τη λήψη των αφίξεων.</p>'; 
        }
    }, () => { container.innerHTML = '<p>Απαιτείται άδεια τοποθεσίας για εύρεση στάσεων.</p>'; });
}

function getDistance(lat1, lon1, lat2, lon2) {
    if (!lat1 || !lon1 || !lat2 || !lon2) return 9999;
    const R = 6371; const dLat = (lat2 - lat1) * Math.PI / 180; const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon/2) * Math.sin(dLon/2);
    return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)));
}

function isOpenNow(hoursString) {
    const now = new Date(); const currentMinutes = now.getHours() * 60 + now.getMinutes();
    let [openStr, closeStr] = hoursString.split(',')[0].trim().split('-');
    if (!openStr || !closeStr) return false;
    let [openH, openM] = openStr.split(':').map(Number); let [closeH, closeM] = closeStr.split(':').map(Number);
    if (closeH === 0 && closeM === 0) closeH = 24; 
    const openMinutes = openH * 60 + openM; const closeMinutes = closeH * 60 + closeM;
    if (closeMinutes < openMinutes) return currentMinutes >= openMinutes || currentMinutes <= closeMinutes;
    return currentMinutes >= openMinutes && currentMinutes < closeMinutes;
}

async function findNearest() {
    const container = document.getElementById('duty-content');
    container.innerHTML = '<p>Εντοπισμός...</p>';
    navigator.geolocation.getCurrentPosition(async (pos) => {
        try {
            userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            const res = await fetch(`${API_BASE}/api/health`);
            const data = await res.json();
            const openPharmacies = data.pharmacies.filter(p => isOpenNow(p.hours));
            openPharmacies.forEach(p => { p.distance = getDistance(userLocation.lat, userLocation.lng, p.lat, p.lon); });
            openPharmacies.sort((a, b) => a.distance - b.distance);
            const nearest = openPharmacies.slice(0, 5);

            if (nearest.length > 0) {
                let html = '<button onclick="findNearest()" class="primary-btn" style="margin-bottom: 15px;">Ανανέωση</button><ul class="eq-list">';
                nearest.forEach(p => {
                    const distText = p.distance === 9999 ? "Κοντά" : (p.distance < 1 ? `${Math.round(p.distance * 1000)} μ.` : `${p.distance.toFixed(1)} χλμ.`);
                    const mapLink = p.lat && p.lon ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}" target="_blank" style="display:inline-block; margin-top:5px; font-size:0.8rem; color:var(--primary-color);">Οδηγίες Χάρτη</a>` : '';
                    html += `<li><div class="eq-info"><strong>${p.name}</strong><br><small>${p.address}</small><br><small>Τηλ: <a href="tel:${p.phone}">${p.phone}</a></small>${mapLink}</div><div style="text-align:right; min-width: 80px;"><span class="eq-mag">${distText}</span><br><small style="color:var(--text-muted); font-size:0.75rem;">${p.hours}</small></div></li>`;
                });
                container.innerHTML = html + '</ul>';
            } else { container.innerHTML = '<p>Δεν βρέθηκαν ανοιχτά φαρμακεία.</p>'; }
        } catch (e) { container.innerHTML = '<p>Σφάλμα.</p>'; }
    }, () => { container.innerHTML = '<p>Απαιτείται άδεια.</p>'; });
}

document.addEventListener('DOMContentLoaded', () => {
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition((pos) => {
            userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            fetchRoutes(); fetchWorkRoute();
        }, () => { fetchRoutes(); fetchWorkRoute(); });
    } else {
        fetchRoutes(); fetchWorkRoute();
    }

    fetchTrafficIncidents().then(() => { 
        fetchWeather(); 
        fetchTraffic(); 
        fetchHospitals(); 
        fetchAirport(); 
        fetchNews(); 
    });
    
    setInterval(() => { 
        fetchWeather(); 
        fetchTraffic(); 
        fetchAirport(); 
        fetchNews(); 
        fetchTrafficIncidents(); 
        fetchRoutes(); 
        fetchWorkRoute();
    }, 300000);
    
    if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js'));
});