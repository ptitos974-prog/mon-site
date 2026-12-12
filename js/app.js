'use strict';

/* ==========================================================================
   Antomani Weight — logique principale
   Règle de points unique : 1 point ≈ 80 kcal (base d'aliments, scan IA, sport)
   ========================================================================== */

// ---------- État global ----------
let userData = {};
let consumedFoods = [];
let activities = [];
let currentCategory = 'all';
let totalCalories = 0;
let totalSteps = 0;
let currentWeekOffset = 0;
let historyData = {};
let weeklyExtraPoints = 0;   // points mis de côté pour la semaine
let usedWeeklyPoints = 0;    // bonus utilisés aujourd'hui
let savedToday = 0;          // points mis de côté aujourd'hui (déduits du budget du jour)
let currentWeekKey = '';
let currentDayKey = '';
let visibleFoods = [];
let resetting = false;

const STORAGE_KEY = 'antomaniWeightData';
const BACKUP_KEY = 'antomaniWeightBackup';
const KCAL_PER_POINT = 80;
const STEPS_PER_POINT = 2000;

const CATEGORY_LABELS = {
    fruits: 'fruits', legumes: 'légumes', proteines: 'protéines', laitier: 'laitier',
    cereales: 'céréales', charcuterie: 'charcuterie', fast_food: 'fast food',
    street_food: 'street food', plats_cuisines: 'plats cuisinés', desserts: 'desserts',
    supplements: 'suppléments', sauces: 'sauces', plaisir: 'plaisir', boissons: 'boissons'
};

// ---------- Utilitaires ----------
function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
}
const pad2 = n => String(n).padStart(2, '0');
const round1 = n => Math.round(n * 10) / 10;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const toNum = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const el = id => document.getElementById(id);
const normalize = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const timeNow = () => new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

// Dates en heure LOCALE (jamais toISOString, qui est en UTC)
function getDateKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}
function getMonday(date) {
    const m = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const dow = m.getDay();
    m.setDate(m.getDate() - (dow === 0 ? 6 : dow - 1));
    return m;
}
function getCurrentWeekKey() { return getDateKey(getMonday(new Date())); }
function getNextMondayDate() {
    const m = getMonday(new Date());
    m.setDate(m.getDate() + 7);
    return m.toLocaleDateString('fr-FR');
}
function getWeekDates(offset = 0) {
    const monday = getMonday(new Date());
    monday.setDate(monday.getDate() + offset * 7);
    return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        return d;
    });
}

function showToast(message) {
    const toast = el('toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.remove('show'), 3000);
}

// ---------- Modales ----------
function openModal(html) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `<div class="modal-box">${html}</div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(overlay); });
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
    return overlay;
}
function closeModal(overlay) {
    if (overlay) overlay.remove();
    if (!document.querySelector('.modal-overlay')) document.body.style.overflow = '';
}

// ---------- Totaux du jour ----------
function getDayTotals() {
    const base = toNum(userData.dailyPoints, 25);
    const consumed = round1(consumedFoods.reduce((s, f) => s + toNum(f.totalPoints), 0));
    const activity = activities.reduce((s, a) => s + toNum(a.points), 0);
    const available = round1(base + activity + usedWeeklyPoints - savedToday);
    const protein = round1(consumedFoods.reduce((sum, f) => sum + toNum(f.totalProtein), 0));
    return { base, consumed, activity, bonus: usedWeeklyPoints, saved: savedToday, available, remaining: round1(available - consumed), protein };
}

// ---------- Persistance ----------
function buildSnapshot() {
    return {
        userData, consumedFoods, activities, totalCalories, totalSteps, historyData,
        weeklyExtraPoints, currentWeekKey, usedWeeklyPoints, savedToday,
        dayKey: currentDayKey, lastSaved: new Date().toISOString()
    };
}

function archiveToday() {
    const hasContent = consumedFoods.length || activities.length || usedWeeklyPoints || savedToday;
    if (!currentDayKey) return;
    if (hasContent) {
        historyData[currentDayKey] = {
            consumedFoods: consumedFoods.map(f => ({ ...f })),
            activities: activities.map(a => ({ ...a })),
            totalCalories, totalSteps,
            dailyPoints: toNum(userData.dailyPoints, 25),
            usedWeeklyPoints, savedPoints: savedToday,
            lastSaved: new Date().toISOString()
        };
    } else {
        delete historyData[currentDayKey];
    }
}

function saveData() {
    if (resetting) return;
    archiveToday();
    try {
        const json = JSON.stringify(buildSnapshot());
        localStorage.setItem(STORAGE_KEY, json);
        localStorage.setItem(BACKUP_KEY, json);
    } catch (error) {
        console.error('Erreur de sauvegarde', error);
        showToast('⚠️ Erreur lors de la sauvegarde');
    }
}

function resetDailyState() {
    consumedFoods = []; activities = [];
    totalCalories = 0; totalSteps = 0;
    usedWeeklyPoints = 0; savedToday = 0;
}

function initializeDefaultData() {
    userData = {}; historyData = {};
    resetDailyState();
    weeklyExtraPoints = 0;
    currentWeekKey = getCurrentWeekKey();
    currentDayKey = getDateKey(new Date());
}

// Applique un snapshot (chargement, backup ou import) avec validation
function applySnapshot(data) {
    userData = isObj(data.userData) ? data.userData : {};
    historyData = isObj(data.historyData) ? data.historyData : {};
    weeklyExtraPoints = Math.max(0, toNum(data.weeklyExtraPoints));
    currentWeekKey = typeof data.currentWeekKey === 'string' ? data.currentWeekKey : getCurrentWeekKey();

    const today = getDateKey(new Date());
    const savedDay = typeof data.dayKey === 'string' ? data.dayKey
        : (data.lastSaved ? getDateKey(new Date(data.lastSaved)) : null);

    const cleanFoods = Array.isArray(data.consumedFoods)
        ? data.consumedFoods.filter(f => isObj(f) && Number.isFinite(Number(f.totalPoints))) : [];
    const cleanActivities = Array.isArray(data.activities)
        ? data.activities.filter(a => isObj(a) && (a.type === 'calories' || a.type === 'steps')) : [];

    if (savedDay === today) {
        consumedFoods = cleanFoods;
        activities = cleanActivities;
        totalCalories = toNum(data.totalCalories);
        totalSteps = toNum(data.totalSteps);
        usedWeeklyPoints = toNum(data.usedWeeklyPoints);
        savedToday = toNum(data.savedToday);
    } else {
        // Jour précédent : on s'assure qu'il est bien archivé, puis on repart à zéro
        if (savedDay && !historyData[savedDay] && (cleanFoods.length || cleanActivities.length)) {
            historyData[savedDay] = {
                consumedFoods: cleanFoods, activities: cleanActivities,
                totalCalories: toNum(data.totalCalories), totalSteps: toNum(data.totalSteps),
                dailyPoints: toNum(userData.dailyPoints, 25),
                usedWeeklyPoints: toNum(data.usedWeeklyPoints), savedPoints: toNum(data.savedToday)
            };
        }
        resetDailyState();
        if (savedDay) setTimeout(() => showToast('🌅 Nouveau jour !'), 500);
    }
    currentDayKey = today;
    checkWeeklyReset();
}

function loadData() {
    for (const key of [STORAGE_KEY, BACKUP_KEY]) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) continue;
            const data = JSON.parse(raw);
            if (!isObj(data)) continue;
            applySnapshot(data);
            if (key === BACKUP_KEY) showToast('🔄 Données restaurées depuis la sauvegarde');
            return;
        } catch (error) {
            console.error(`Lecture de ${key} impossible`, error);
        }
    }
    initializeDefaultData();
}

// Détection du changement de jour (app laissée ouverte, PWA réactivée…)
function checkNewDay() {
    const today = getDateKey(new Date());
    if (today === currentDayKey) return;
    saveData();                       // archive la journée écoulée
    resetDailyState();
    currentDayKey = today;
    checkWeeklyReset();
    saveData();
    refreshAll();
    showToast('🌅 Nouveau jour !');
}

function refreshAll() {
    updateDisplay();
    updateWeeklyPointsDisplay();
    updateHistoryDisplay();
    renderFoodGrid();
}

// ---------- Export / Import ----------
function exportData() {
    const data = { ...buildSnapshot(), exportDate: new Date().toISOString(), version: '3.0' };
    const json = JSON.stringify(data, null, 2);
    const name = `antomani-weight-${getDateKey(new Date())}.json`;

    (async () => {
        try {
            const file = new File([json], name, { type: 'application/json' });
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file], title: 'Antomani Weight' });
                showToast('📤 Données exportées');
                return;
            }
        } catch (e) {
            if (e && e.name === 'AbortError') return;
        }
        try {
            const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
            const a = document.createElement('a');
            a.href = url; a.download = name;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            showToast('📤 Données exportées');
        } catch (e) {
            showExportModal(json);
        }
    })();
}

function showExportModal(json) {
    const ov = openModal(`
        <h3>📤 Copie tes données</h3>
        <p class="hint">Copie ce texte et enregistre-le dans un fichier .json.</p>
        <textarea readonly rows="8" style="margin-top:8px;"></textarea>
        <div class="modal-actions">
            <button class="btn btn-primary-solid" data-act="copy">📋 Copier</button>
            <button class="btn btn-secondary" data-act="close">Fermer</button>
        </div>`);
    const ta = ov.querySelector('textarea');
    ta.value = json;
    ov.querySelector('[data-act="copy"]').onclick = async () => {
        try { await navigator.clipboard.writeText(json); showToast('📋 Copié !'); }
        catch { ta.select(); showToast('Sélectionné : copie-le manuellement'); }
    };
    ov.querySelector('[data-act="close"]').onclick = () => closeModal(ov);
}

function importData() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = event => {
        const file = event.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = e => {
            try {
                const data = JSON.parse(e.target.result);
                if (!isObj(data) || (!isObj(data.userData) && !isObj(data.historyData))) {
                    showToast('❌ Fichier invalide');
                    return;
                }
                if (!confirm('Remplacer toutes tes données actuelles par celles de ce fichier ?')) return;
                saveData();   // sauvegarde de sécurité de l'état actuel (copie dans BACKUP_KEY)
                applySnapshot(data);
                loadProfileData();
                refreshAll();
                saveData();
                showToast('📥 Données importées !');
            } catch (error) {
                console.error('Import impossible', error);
                showToast('❌ Erreur lors de l\'import');
            }
        };
        reader.readAsText(file);
    };
    input.click();
}

function resetAllData() {
    if (!confirm('⚠️ Effacer toutes les données (profil, historique, aliments du jour) ?')) return;
    resetting = true;   // empêche toute sauvegarde pendant le rechargement
    try {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(BACKUP_KEY);
    } catch (e) { /* ignore */ }
    location.reload();
}

// ---------- Points bonus (semaine) ----------
function checkWeeklyReset() {
    const newKey = getCurrentWeekKey();
    if (currentWeekKey && currentWeekKey !== newKey) {
        weeklyExtraPoints = 0;
        showToast('📅 Nouvelle semaine ! Points bonus remis à zéro.');
    }
    currentWeekKey = newKey;
}

function saveRemainingPoints() {
    const { remaining } = getDayTotals();
    if (remaining <= 0) {
        showToast('❌ Aucun point restant à mettre de côté');
        return;
    }
    weeklyExtraPoints = round1(weeklyExtraPoints + remaining);
    savedToday = round1(savedToday + remaining);   // déduit du budget du jour : impossible de le recliquer en double
    updateDisplay();
    updateWeeklyPointsDisplay();
    saveData();
    showToast(`💰 ${remaining} pts mis de côté ! Total bonus : ${weeklyExtraPoints}`);
}

function useWeeklyPoints() {
    if (weeklyExtraPoints <= 0) {
        showToast('❌ Aucun point bonus disponible');
        return;
    }
    const answer = prompt(`Combien de points bonus utiliser ? (disponibles : ${weeklyExtraPoints})`);
    if (answer === null) return;
    const points = parseFloat(String(answer).replace(',', '.'));
    if (!Number.isFinite(points) || points <= 0) { showToast('❌ Nombre invalide'); return; }
    if (points > weeklyExtraPoints) { showToast('❌ Pas assez de points bonus'); return; }

    weeklyExtraPoints = round1(weeklyExtraPoints - points);
    usedWeeklyPoints = round1(usedWeeklyPoints + points);
    updateDisplay();
    updateWeeklyPointsDisplay();
    saveData();
    showToast(`🍕 +${points} pts bonus. Restants : ${weeklyExtraPoints}`);
}

function updateWeeklyPointsDisplay() {
    el('weeklyPointsDisplay').textContent = weeklyExtraPoints;
    el('nextResetDate').textContent = getNextMondayDate();
}

// ---------- Onglets ----------
function showTab(tabName) {
    document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.nav-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tabName));
    el(tabName).classList.add('active');
    if (tabName === 'history') updateHistoryDisplay();
}

// ---------- Profil ----------
function setModeUI(mode) {
    el('autoMode').classList.toggle('active', mode === 'auto');
    el('manualMode').classList.toggle('active', mode === 'manual');
    el('autoModeForm').style.display = mode === 'auto' ? 'block' : 'none';
    el('manualModeForm').style.display = mode === 'manual' ? 'block' : 'none';
}

function toggleCalculationMode(mode) {
    setModeUI(mode);
    userData.calculationMode = mode;
    if (mode === 'auto') calculatePoints();
    saveData();
}

function calculatePoints() {
    const name = el('userName').value.trim();
    const age = parseInt(el('userAge').value, 10);
    const gender = el('userGender').value;
    const height = parseInt(el('userHeight').value, 10);
    const weight = parseFloat(el('currentWeight').value);
    const targetWeight = parseFloat(el('targetWeight').value);
    const activityLevel = parseFloat(el('activityLevel').value);
    const requestedLoss = parseFloat(el('weightLossGoal').value);

    refreshProteinSuggestion();
    if (!age || !gender || !height || !weight || !targetWeight || !activityLevel || !requestedLoss) {
        el('calculationResults').style.display = 'none';
        return;
    }

    // Mifflin-St Jeor
    const bmr = 10 * weight + 6.25 * height - 5 * age + (gender === 'male' ? 5 : -161);
    const tdee = bmr * activityLevel;

    const warnings = [];
    let goal = requestedLoss;
    if (targetWeight >= weight) {
        goal = 0;
        warnings.push('Objectif ≥ poids actuel : calcul au maintien (pas de déficit).');
    } else {
        const maxLoss = Math.round(weight * 0.01 * 100) / 100;   // ≈ 1 % du poids / semaine
        if (goal > maxLoss) {
            goal = maxLoss;
            warnings.push(`Perte limitée à ${maxLoss} kg/semaine (≈ 1 % de ton poids) par prudence.`);
        }
    }

    const wantedDeficit = (goal * 7700) / 7;
    const deficit = Math.min(wantedDeficit, tdee * 0.25);
    const minKcal = gender === 'male' ? 1500 : 1200;
    const targetCalories = Math.max(minKcal, tdee - deficit);
    const actualDeficit = Math.max(0, tdee - targetCalories);
    if (tdee - deficit < minKcal) warnings.push(`Plancher de sécurité appliqué : ${minKcal} kcal/jour minimum.`);

    const points = Math.round(targetCalories / KCAL_PER_POINT);

    const heightM = height / 100;
    const currentBMI = weight / (heightM * heightM);
    const targetBMI = targetWeight / (heightM * heightM);
    if (targetBMI < 18.5) warnings.push('⚠️ Ton IMC objectif est inférieur à 18,5 : parle-en à un professionnel de santé.');

    el('bmrResult').textContent = Math.round(bmr) + ' kcal/jour';
    el('tdeeResult').textContent = Math.round(tdee) + ' kcal/jour';
    el('deficitResult').textContent = Math.round(actualDeficit) + ' kcal/jour';
    el('targetCaloriesResult').textContent = Math.round(targetCalories) + ' kcal/jour';
    el('finalPoints').textContent = points;
    el('calculationExplanation').textContent =
        goal > 0 ? `Objectif : ${goal} kg/semaine. 1 point ≈ ${KCAL_PER_POINT} kcal.` : `Maintien du poids. 1 point ≈ ${KCAL_PER_POINT} kcal.`;

    const info = el('genderRangeInfo');
    if (warnings.length) {
        el('genderRangeText').innerHTML = warnings.map(esc).join('<br>');
        info.style.display = 'block';
    } else {
        info.style.display = 'none';
    }
    el('calculationResults').style.display = 'block';

    el('currentBMI').textContent = currentBMI.toFixed(1);
    el('targetBMI').textContent = targetBMI.toFixed(1);
    el('bmrDisplay').textContent = Math.round(bmr) + ' kcal';
    el('calculatedPoints').textContent = points;

    userData.profile = {
        name, age, gender, height, weight, targetWeight, activityLevel,
        weightLossGoal: requestedLoss, bmr, tdee, targetCalories, dailyPoints: points
    };
    // En mode manuel, le calcul s'affiche mais ne touche pas aux points choisis
    if (userData.calculationMode !== 'manual') userData.dailyPoints = points;

    updateProfileStatus();
    saveData();
    updateDisplay();
}

function updateManualPoints() {
    const points = parseInt(el('manualPoints').value, 10);
    if (points && points >= 10 && points <= 80) {
        userData.dailyPoints = points;
        updateProfileStatus();
        updateDisplay();
        saveData();
    }
}

function updateProfileStatus() {
    if (!userData.dailyPoints) return;
    el('profileStatus').classList.add('profile-complete');
    el('profileTitle').textContent = `👋 Bonjour ${userData.profile?.name || 'Utilisateur'}`;
    el('profileSubtitle').textContent = `Profil configuré - ${userData.dailyPoints} points/jour`;
    el('profileStats').style.display = userData.profile ? 'block' : 'none';
}

function saveProfile() {
    const mode = userData.calculationMode || 'auto';
    if (mode === 'auto') {
        const required = ['userName', 'userAge', 'userGender', 'userHeight', 'currentWeight', 'targetWeight', 'activityLevel', 'weightLossGoal'];
        if (required.some(id => !el(id).value)) { showToast('⚠️ Remplis tous les champs'); return; }
        calculatePoints();
        if (!userData.profile) { showToast('⚠️ Calcul impossible'); return; }
    } else {
        const points = parseInt(el('manualPoints').value, 10);
        if (!points || points < 10 || points > 80) { showToast('⚠️ Points entre 10 et 80'); return; }
        userData.dailyPoints = points;
        updateProfileStatus();
        updateDisplay();
    }
    saveData();
    showToast('✅ Profil sauvegardé !');
}

function loadProfileData() {
    const mode = userData.calculationMode === 'manual' ? 'manual' : 'auto';
    setModeUI(mode);
    if (mode === 'manual') el('manualPoints').value = userData.dailyPoints || '';

    const p = userData.profile;
    if (p) {
        el('userName').value = p.name || '';
        el('userAge').value = p.age || '';
        el('userGender').value = p.gender || '';
        el('userHeight').value = p.height || '';
        el('currentWeight').value = p.weight || '';
        el('targetWeight').value = p.targetWeight || '';
        el('activityLevel').value = p.activityLevel || '';
        el('weightLossGoal').value = p.weightLossGoal || '';
        calculatePoints();
    }
    el('proteinGoal').value = userData.proteinGoal || '';
    refreshProteinSuggestion();
    updateProfileStatus();
}

// ---------- Protéines ----------
const PROTEIN_PER_KG = 1.6;

function getProteinGoal() {
    const manual = toNum(userData.proteinGoal);
    if (manual >= 20) return Math.round(manual);
    const weight = toNum(userData.profile && userData.profile.weight) || toNum(el('currentWeight') && el('currentWeight').value);
    return weight > 0 ? Math.round(weight * PROTEIN_PER_KG) : 0;
}

function updateProteinGoal() {
    const raw = el('proteinGoal').value;
    const v = parseInt(raw, 10);
    if (v >= 20 && v <= 400) userData.proteinGoal = v;
    else if (!raw) delete userData.proteinGoal;
    else return;
    refreshProteinSuggestion();
    updateDisplay();
    saveData();
}

function refreshProteinSuggestion() {
    const box = el('proteinSuggestion');
    if (!box) return;
    const weight = toNum(userData.profile && userData.profile.weight) || toNum(el('currentWeight').value);
    box.textContent = weight > 0
        ? `Suggestion automatique : ${Math.round(weight * PROTEIN_PER_KG)} g/jour (${PROTEIN_PER_KG} g par kg).`
        : 'Renseigne ton poids pour obtenir une suggestion.';
}

function updateProteinDisplay(grams) {
    const goal = getProteinGoal();
    el('proteinDisplay').textContent = `${grams} g`;
    el('proteinGoalText').textContent = goal ? `/ ${goal} g` : '';
    el('proteinBar').style.width = (goal ? Math.min(100, (grams / goal) * 100) : 0) + '%';
}

// ---------- Aliments ----------
function renderFoodGrid() {
    const term = normalize(el('foodSearch').value.trim());
    visibleFoods = foodDatabase.filter(food =>
        (currentCategory === 'all' || (currentCategory === 'highprotein' ? toNum(food.p) >= 15 : food.category === currentCategory)) &&
        (!term || normalize(food.name).includes(term)));
    if (currentCategory === 'highprotein') visibleFoods.sort((a, b) => toNum(b.p) - toNum(a.p));

    el('foodGrid').innerHTML = visibleFoods.map((food, i) => {
        let cls = 'food-points';
        if (food.points === 0) cls += ' points-zero';
        else if (food.points >= 10) cls += ' points-high';
        return `
            <div class="food-item">
                <div class="food-icon">${esc(food.icon)}</div>
                <div class="food-info">
                    <div class="food-name">${esc(food.name)}</div>
                    <div class="food-category">${esc(CATEGORY_LABELS[food.category] || food.category)} · <span class="food-protein">${toNum(food.p)} g prot.</span></div>
                </div>
                <div class="${cls}">${food.points} pts</div>
                <button class="btn btn-add" data-idx="${i}" aria-label="Ajouter ${esc(food.name)}">+</button>
            </div>`;
    }).join('') || '<div class="hint" style="text-align:center;padding:15px;">Aucun aliment trouvé. Tu peux l\'ajouter avec « Aliment personnalisé ».</div>';
}

function filterByCategory(category) {
    currentCategory = category;
    document.querySelectorAll('.category-btn').forEach(b => b.classList.toggle('active', b.dataset.cat === category || (category === 'all' && !b.dataset.cat)));
    renderFoodGrid();
}

function addEntry(name, points, icon, protein = 0) {
    const total = round1(Math.max(0, points));
    const prot = round1(Math.max(0, toNum(protein)));
    consumedFoods.push({
        name, points: total, quantity: 1, totalPoints: total,
        protein: prot, totalProtein: prot,
        time: timeNow(), icon: icon || '🍽️'
    });
    updateDisplay();
    saveData();
    showToast(`✅ ${name} - ${total} pts`);
}

function showPortionModal(food) {
    const ov = openModal(`
        <h3>${esc(food.name)}</h3>
        <p class="hint" style="margin-bottom:10px;">Base : <strong>${food.points} pts</strong> · <strong>${toNum(food.p)} g</strong> de protéines (estimation)</p>
        <label for="portionQuantity">Quantité</label>
        <input type="number" id="portionQuantity" value="1" min="0.1" step="0.1" inputmode="decimal"
               style="height:50px; font-size:1.3rem; text-align:center; font-weight:bold;">
        <small class="hint" style="display:block;">0.5 = demi-portion, 2 = double portion</small>
        <div style="background:linear-gradient(135deg,#667eea 0%,#764ba2 100%);padding:15px;border-radius:8px;margin-top:15px;text-align:center;color:#fff;">
            <div style="font-size:0.8rem;opacity:0.9;">Total des points</div>
            <div style="font-size:2rem;font-weight:bold;margin-top:5px;" class="pm-total">${food.points}</div>
            <div style="font-size:0.85rem;margin-top:4px;opacity:0.95;">💪 <span class="pm-prot">${toNum(food.p)}</span> g de protéines</div>
        </div>
        <div class="modal-actions">
            <button class="btn btn-primary-solid" data-act="add">✅ Ajouter</button>
            <button class="btn btn-secondary" data-act="cancel">Annuler</button>
        </div>`);
    const qtyInput = ov.querySelector('#portionQuantity');
    const total = ov.querySelector('.pm-total');
    const protTotal = ov.querySelector('.pm-prot');
    const qty = () => { const v = parseFloat(String(qtyInput.value).replace(',', '.')); return Number.isFinite(v) && v > 0 ? v : 1; };
    qtyInput.addEventListener('input', () => {
        total.textContent = round1(food.points * qty());
        protTotal.textContent = round1(toNum(food.p) * qty());
    });
    ov.querySelector('[data-act="add"]').onclick = () => {
        const q = qty();
        addEntry(q !== 1 ? `${food.name} (x${q})` : food.name, food.points * q, food.icon, toNum(food.p) * q);
        closeModal(ov);
    };
    ov.querySelector('[data-act="cancel"]').onclick = () => closeModal(ov);
}

function showCustomFoodModal() {
    const ov = openModal(`
        <h3>➕ Aliment personnalisé</h3>
        <label for="customFoodName">Nom</label>
        <input type="text" id="customFoodName" placeholder="Ex : Sandwich maison" maxlength="80">
        <label for="customFoodPoints">Nombre de points</label>
        <input type="number" id="customFoodPoints" placeholder="Ex : 8" min="0" step="0.5" inputmode="decimal">
        <small class="hint" style="display:block;">💡 1 point ≈ ${KCAL_PER_POINT} calories</small>
        <label for="customFoodProtein">Protéines en grammes (optionnel)</label>
        <input type="number" id="customFoodProtein" placeholder="Ex : 20" min="0" step="0.5" inputmode="decimal">
        <label for="customFoodIcon">Emoji (optionnel)</label>
        <input type="text" id="customFoodIcon" placeholder="🍽️" maxlength="4" style="font-size:1.5rem;text-align:center;">
        <div class="modal-actions">
            <button class="btn btn-primary-solid" data-act="add">✅ Ajouter</button>
            <button class="btn btn-secondary" data-act="cancel">Annuler</button>
        </div>`);
    ov.querySelector('[data-act="add"]').onclick = () => {
        const name = ov.querySelector('#customFoodName').value.trim();
        const points = parseFloat(String(ov.querySelector('#customFoodPoints').value).replace(',', '.'));
        const icon = ov.querySelector('#customFoodIcon').value.trim() || '🍽️';
        const protein = parseFloat(String(ov.querySelector('#customFoodProtein').value).replace(',', '.'));
        if (!name) { showToast('⚠️ Entre un nom'); return; }
        if (!Number.isFinite(points) || points < 0) { showToast('⚠️ Nombre de points invalide'); return; }
        closeModal(ov);
        addEntry(name, points, icon, Number.isFinite(protein) && protein > 0 ? protein : 0);
    };
    ov.querySelector('[data-act="cancel"]').onclick = () => closeModal(ov);
}

function removeFood(index) {
    const food = consumedFoods[index];
    if (!food) return;
    if (food.quantity > 1) {
        food.quantity -= 1;
        food.totalPoints = round1(food.quantity * food.points);
        food.totalProtein = round1(food.quantity * toNum(food.protein));
    } else {
        consumedFoods.splice(index, 1);
    }
    updateDisplay();
    saveData();
    showToast(`❌ Retiré : ${food.name}`);
}

// ---------- Sport ----------
const caloriesToPoints = c => Math.floor(c / KCAL_PER_POINT);
const stepsToPoints = s => Math.floor(s / STEPS_PER_POINT);

function updateCaloriesPoints() {
    el('caloriesPoints').textContent = caloriesToPoints(parseInt(el('caloriesInput').value, 10) || 0);
}
function updateStepsPoints() {
    el('stepsPoints').textContent = stepsToPoints(parseInt(el('stepsInput').value, 10) || 0);
}

// Recalcule les points de chaque ligne de façon cumulative (points gagnés à chaque ajout)
function recalculateAllActivityPoints() {
    let cal = 0, steps = 0;
    activities.forEach(a => {
        if (a.type === 'calories') {
            const before = caloriesToPoints(cal); cal += a.value;
            a.points = caloriesToPoints(cal) - before;
        } else {
            const before = stepsToPoints(steps); steps += a.value;
            a.points = stepsToPoints(steps) - before;
        }
    });
    totalCalories = cal;
    totalSteps = steps;
}

function addCaloriesActivity() {
    const value = parseInt(el('caloriesInput').value, 10);
    if (!value || value <= 0) { showToast('⚠️ Entre un nombre de calories valide'); return; }
    activities.push({ type: 'calories', value, points: 0, time: timeNow() });
    recalculateAllActivityPoints();
    const gained = activities[activities.length - 1].points;
    el('caloriesInput').value = '';
    updateCaloriesPoints();
    updateDisplay();
    saveData();
    showToast(gained > 0 ? `🔥 ${value} kcal (+${gained} pts)` : `🔥 ${value} kcal ajoutées (pas encore de point)`);
}

function addStepsActivity() {
    const value = parseInt(el('stepsInput').value, 10);
    if (!value || value <= 0) { showToast('⚠️ Entre un nombre de pas valide'); return; }
    activities.push({ type: 'steps', value, points: 0, time: timeNow() });
    recalculateAllActivityPoints();
    const gained = activities[activities.length - 1].points;
    el('stepsInput').value = '';
    updateStepsPoints();
    updateDisplay();
    saveData();
    showToast(gained > 0 ? `🚶 ${value.toLocaleString('fr-FR')} pas (+${gained} pts)` : `🚶 ${value.toLocaleString('fr-FR')} pas ajoutés (pas encore de point)`);
}

function removeActivity(index) {
    activities.splice(index, 1);
    recalculateAllActivityPoints();
    updateDisplay();
    saveData();
}

function updateCumulativeDisplays() {
    el('totalCaloriesDisplay').textContent = totalCalories.toLocaleString('fr-FR');
    el('totalCaloriesPoints').textContent = caloriesToPoints(totalCalories);
    el('totalStepsDisplay').textContent = totalSteps.toLocaleString('fr-FR');
    el('totalStepsPoints').textContent = stepsToPoints(totalSteps);
}

function updateActivityDisplay() {
    const section = el('activitiesSection');
    if (!activities.length) { section.style.display = 'none'; return; }
    section.style.display = 'block';
    el('activitiesList').innerHTML = activities.map((a, i) => `
        <div class="consumed-item">
            <div style="font-size:1.2rem;">${a.type === 'calories' ? '🔥' : '🚶‍♂️'}</div>
            <div style="flex:1;">
                <div style="font-weight:600;font-size:0.9rem;">
                    ${a.type === 'calories' ? `${toNum(a.value)} calories` : `${toNum(a.value).toLocaleString('fr-FR')} pas`}
                    ${a.source === 'sync' ? '<span class="consumed-badge">🔗 sync</span>' : ''}
                </div>
                <div style="font-size:0.75rem;color:#636e72;">${esc(a.time)}</div>
            </div>
            <div style="font-weight:bold;color:#56ab2f;margin-right:8px;">${a.points > 0 ? '+' + a.points : '0'}</div>
            <button class="btn btn-remove" onclick="removeActivity(${i})" aria-label="Supprimer">-</button>
        </div>`).join('');
    el('totalActivityPoints').textContent = activities.reduce((s, a) => s + toNum(a.points), 0);
}

// ---------- Affichage principal ----------
function updateDisplay() {
    const t = getDayTotals();
    el('dailyPointsDisplay').textContent = `${t.consumed} / ${t.available}`;
    el('remainingPointsDisplay').textContent = t.remaining;
    el('basePointsDisplay').textContent = t.base;
    el('activityPointsDisplay').textContent = t.activity;
    el('cheatPointsDisplay').textContent = t.bonus;
    el('savedWrap').style.display = t.saved > 0 ? 'inline' : 'none';
    el('savedPointsDisplay').textContent = t.saved;

    const pct = t.available > 0 ? Math.min((t.consumed / t.available) * 100, 100) : (t.consumed > 0 ? 100 : 0);
    const bar = el('progressBar');
    bar.style.width = pct + '%';
    bar.style.background = t.remaining < 0 ? '#ff7675' : 'white';

    updateProteinDisplay(t.protein);
    updateConsumedFoodsDisplay();
    updateActivityDisplay();
    updateCumulativeDisplays();
}

function updateConsumedFoodsDisplay() {
    const section = el('consumedSection');
    if (!consumedFoods.length) { section.style.display = 'none'; return; }
    section.style.display = 'block';
    el('consumedFoods').innerHTML = consumedFoods.map((f, i) => `
        <div class="consumed-item">
            <div style="font-size:1.2rem;">${esc(f.icon || '🍽️')}</div>
            <div style="flex:1;min-width:0;">
                <div style="font-weight:600;font-size:0.9rem;word-break:break-word;">${esc(f.name)} ${f.quantity > 1 ? `(x${f.quantity})` : ''}</div>
                <div style="font-size:0.75rem;color:#636e72;">${esc(f.time || '')}${toNum(f.totalProtein) > 0 ? ` · 💪 ${toNum(f.totalProtein)} g` : ''}</div>
            </div>
            <div style="font-weight:bold;color:#667eea;margin-right:8px;">${f.totalPoints}</div>
            <button class="btn btn-remove" onclick="removeFood(${i})" aria-label="Retirer">-</button>
        </div>`).join('');
    el('totalPointsConsumed').textContent = round1(consumedFoods.reduce((s, f) => s + toNum(f.totalPoints), 0));
}

// ---------- Historique ----------
function changeWeek(direction) {
    currentWeekOffset += direction;
    updateHistoryDisplay();
}

function dayNumbers(dateKey, isToday) {
    if (isToday) {
        const t = getDayTotals();
        return { consumed: t.consumed, activity: t.activity, bonus: t.bonus, remaining: t.remaining, has: true };
    }
    const d = historyData[dateKey];
    if (!isObj(d)) return { consumed: 0, activity: 0, bonus: 0, remaining: 0, has: false };
    const consumed = round1((d.consumedFoods || []).reduce((s, f) => s + toNum(f.totalPoints), 0));
    const activity = (d.activities || []).reduce((s, a) => s + toNum(a.points), 0);
    const bonus = toNum(d.usedWeeklyPoints);
    const available = toNum(d.dailyPoints, 25) + activity + bonus - toNum(d.savedPoints);
    return { consumed, activity, bonus, remaining: round1(available - consumed), has: true };
}

function updateHistoryDisplay() {
    const weekDates = getWeekDates(currentWeekOffset);
    const todayKey = getDateKey(new Date());
    el('currentWeekDisplay').textContent =
        `${weekDates[0].toLocaleDateString('fr-FR')} - ${weekDates[6].toLocaleDateString('fr-FR')}`;
    const dayNames = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

    el('dayCards').innerHTML = weekDates.map((date, i) => {
        const key = getDateKey(date);
        const isToday = key === todayKey;
        const n = dayNumbers(key, isToday);
        return `
            <div class="day-card ${isToday ? 'today' : ''} ${!n.has ? 'no-data' : ''}" onclick="toggleDayDetails('${key}')">
                <div class="day-header">
                    <div class="day-name">${dayNames[i]}</div>
                    <div class="day-date">${date.toLocaleDateString('fr-FR')}</div>
                </div>
                <div class="day-summary">
                    <div class="summary-item"><div class="summary-value">${n.consumed}</div><div class="summary-label">Consommé</div></div>
                    <div class="summary-item"><div class="summary-value">+${n.activity}</div><div class="summary-label">Sport</div></div>
                    <div class="summary-item"><div class="summary-value" style="color:${n.remaining >= 0 ? '#56ab2f' : '#e53e3e'}">${n.remaining}</div><div class="summary-label">Restant</div></div>
                    <div class="summary-item"><div class="summary-value" style="color:#f39c12">${n.bonus}</div><div class="summary-label">Bonus</div></div>
                </div>
                ${n.has
                    ? `<div class="day-details" id="details-${key}">${generateDayDetails(key, isToday)}</div>`
                    : '<div style="text-align:center;padding:10px;color:#636e72;font-size:0.8rem;">Aucune donnée</div>'}
            </div>`;
    }).join('');
}

function generateDayDetails(dateKey, isToday) {
    const d = isToday
        ? { consumedFoods, activities, usedWeeklyPoints, savedPoints: savedToday }
        : historyData[dateKey];
    if (!isObj(d)) return '<div style="text-align:center;padding:10px;">Aucune donnée</div>';

    let html = '';
    const protein = round1((d.consumedFoods || []).reduce((sum, f) => sum + toNum(f.totalProtein), 0));
    if (protein > 0) {
        html += `<div class="detail-section"><div class="detail-title">💪 Protéines</div><div class="detail-list">
            <div class="detail-item"><span>Total du jour</span><span>${protein} g</span></div></div></div>`;
    }
    if (d.consumedFoods && d.consumedFoods.length) {
        html += `<div class="detail-section"><div class="detail-title">🍽️ Aliments consommés</div><div class="detail-list">
            ${d.consumedFoods.map(f => `<div class="detail-item">
                <span>${esc(f.icon || '🍽️')} ${esc(f.name)} ${f.quantity > 1 ? `(x${f.quantity})` : ''}</span>
                <span>${toNum(f.totalPoints)} pts${toNum(f.totalProtein) > 0 ? ` · ${toNum(f.totalProtein)} g` : ''}</span></div>`).join('')}
        </div></div>`;
    }
    if (d.activities && d.activities.length) {
        html += `<div class="detail-section"><div class="detail-title">🏃‍♂️ Activités</div><div class="detail-list">
            ${d.activities.map(a => `<div class="detail-item">
                <span>${a.type === 'calories' ? '🔥 ' + toNum(a.value) + ' calories' : '🚶‍♂️ ' + toNum(a.value).toLocaleString('fr-FR') + ' pas'}</span>
                <span>+${toNum(a.points)} pts</span></div>`).join('')}
        </div></div>`;
    }
    if (toNum(d.usedWeeklyPoints) > 0) {
        html += `<div class="detail-section"><div class="detail-title">🍕 Bonus utilisés</div><div class="detail-list">
            <div class="detail-item"><span>Points bonus</span><span>+${toNum(d.usedWeeklyPoints)} pts</span></div></div></div>`;
    }
    if (toNum(d.savedPoints) > 0) {
        html += `<div class="detail-section"><div class="detail-title">💰 Mis de côté</div><div class="detail-list">
            <div class="detail-item"><span>Points économisés</span><span>-${toNum(d.savedPoints)} pts</span></div></div></div>`;
    }
    return html || '<div style="text-align:center;padding:10px;color:#636e72;">Aucune activité enregistrée</div>';
}

function toggleDayDetails(dateKey) {
    const details = el(`details-${dateKey}`);
    if (details) details.classList.toggle('expanded');
}

// ---------- Initialisation ----------
document.addEventListener('DOMContentLoaded', () => {
    loadData();
    renderFoodGrid();
    loadProfileData();
    updateDisplay();
    updateHistoryDisplay();
    updateWeeklyPointsDisplay();

    el('foodGrid').addEventListener('click', e => {
        const btn = e.target.closest('.btn-add');
        if (btn) showPortionModal(visibleFoods[Number(btn.dataset.idx)]);
    });

    if (typeof initScan === 'function') initScan();
    if (typeof initSync === 'function') initSync();

    saveData();

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
        navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker non enregistré', err));
    }
});

// Sauvegardes : toutes les 30 s, et dès que l'app passe en arrière-plan
setInterval(saveData, 30000);
setInterval(checkNewDay, 60000);
window.addEventListener('pagehide', saveData);
window.addEventListener('blur', saveData);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveData();
    else checkNewDay();
});

document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.activeElement === el('foodSearch')) {
        el('foodSearch').value = '';
        renderFoodGrid();
    }
});
