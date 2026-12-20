// main.js — Orchestration complète (UI tactile + Voix + Scheduler + IA)
import { AssistantClock } from './clock.js';
import { AIBrain } from './ai_brain.js';
import { SchedulerEngine } from './scheduler.js';
import { AudioIO } from './audio_io.js';
import { PluginContext } from './context.js';

import { createPlugin as createLogicPlugin } from './plugin_logic.js';
import { createPlugin as createPostePlugin } from './plugin_poste.js';
import { createPlugin as createExcercicePlugin } from './plugin_exercice.js';

const CMD_ALIASES = {
    temps: 't', heure: 't', demain: 'd', matin: 'm',
    reset: 'r', quitter: 'q', quitte: 'q', ignorer: 'i',
    un: '1', deux: '2', trois: '3', quatre: '4', cinq: '5'
};

const WEATHER_ICONS = {
    sunny: '☀️',
    mostly_sunny: '🌤️',
    partly_cloudy: '⛅',
    overcast: '☁️',
    fog: '🌫️',
    light_rain: '🌦️',
    heavy_rain: '⛈️',
    snow: '❄️'
};

const CONTACTS = [
    { nom: 'SOS / URGENCES', couleur: '#DC2626', ico: '🚨', tel: '144' },
    { nom: 'Jean',           couleur: '#1D4ED8', ico: '👤', tel: '' },
    { nom: 'Annette',        couleur: '#1D4ED8', ico: '👤', tel: '' },
    { nom: 'Voisin Paul',    couleur: '#0369A1', ico: '🏠', tel: '' },
    { nom: 'Voisine Marie',  couleur: '#0369A1', ico: '🏠', tel: '' },
    { nom: 'Taxi',           couleur: '#B45309', ico: '🚕', tel: '' },
    { nom: 'Médecin',        couleur: '#047857', ico: '🩺', tel: '' }
];

const LOCAL_CONFIG_KEY = 'elvy_user_config_v1';

function getLocalConfig() {
    try {
        const raw = localStorage.getItem(LOCAL_CONFIG_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch { return null; }
}

function saveLocalConfig(data) {
    localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(data));
}

function ouvrirEcranConfig(isFirstBoot = false) {
    const ecranPrincipal = document.getElementById('ecran-principal');
    const ecranConfig = document.getElementById('ecran-config');
    const btnFermer = document.getElementById('btn-fermer-config');

    ecranPrincipal.classList.add('hidden');
    ecranConfig.classList.remove('hidden');
    // Cache la croix de fermeture si c'est le tout premier démarrage (onboarding obligatoire)
    btnFermer.style.display = isFirstBoot ? 'none' : 'flex';

    // Charge les données existantes ou valeurs par défaut
    const data = getLocalConfig() || {
        prenom: '',
        secrets: { ai_provider: 'gemini', gemini_api_key: '', groq_api_key: '', gemini_model: 'gemini-2.5-flash' },
        contacts: CONTACTS.map(c => ({ ...c })), // Reprend vos contacts par défaut la 1ère fois
        activitiesCsv: '',
        exercicesCsv: ''
    };

    // Remplit les champs
    document.getElementById('cfg-prenom').value = data.prenom || '';
    document.getElementById('cfg-provider').value = data.secrets?.ai_provider || 'gemini';
    document.getElementById('cfg-gemini-key').value = data.secrets?.gemini_api_key || '';
    document.getElementById('cfg-groq-key').value = data.secrets?.groq_api_key || '';
    if (data.activitiesCsv) document.getElementById('cfg-status-act').textContent = '✔ Fichier en mémoire';
    if (data.exercicesCsv) document.getElementById('cfg-status-exo').textContent = '✔ Fichier en mémoire';

    // Affichage des contacts éditables
    const contactsContainer = document.getElementById('cfg-contacts-list');
    contactsContainer.innerHTML = '';
    const renderContactRow = (c = { nom: '', tel: '', couleur: '#1D4ED8', ico: '👤' }) => {
        const row = document.createElement('div');
        row.className = 'contact-edit-row';
        row.dataset.couleur = c.couleur || '#1D4ED8';
        row.dataset.ico = c.ico || '👤';
        row.innerHTML = `
            <input type="text" class="c-nom" value="${c.nom}" placeholder="Nom" style="flex:1;">
            <input type="tel" class="c-tel" value="${c.tel}" placeholder="Numéro" style="flex:1.2;">
        `;
        contactsContainer.appendChild(row);
    };
    (data.contacts || []).forEach(renderContactRow);

    document.getElementById('btn-add-contact').onclick = () => renderContactRow();

    // Import rapide d'un secrets.json ou d'une sauvegarde
    document.getElementById('cfg-import-json').onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (evt) => {
            const imported = JSON.parse(evt.target.result);
            if (imported.secrets) {
                Object.assign(data, imported);
            } else {
                data.secrets = { ...data.secrets, ...imported };
            }
            document.getElementById('cfg-gemini-key').value = data.secrets.gemini_api_key || '';
            document.getElementById('cfg-groq-key').value = data.secrets.groq_api_key || '';
            document.getElementById('cfg-provider').value = data.secrets.ai_provider || 'gemini';
            if (data.prenom) document.getElementById('cfg-prenom').value = data.prenom;
            alert('Fichier JSON importé !');
        };
        reader.readAsText(file);
    };

    // Import CSV (activities.csv et exercices.csv)
    const bindCsv = (id, key, statusId) => {
        document.getElementById(id).onchange = (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (evt) => {
                data[key] = evt.target.result;
                document.getElementById(statusId).textContent = '✔ Fichier chargé avec succès';
            };
            reader.readAsText(file);
        };
    };
    bindCsv('cfg-csv-activities', 'activitiesCsv', 'cfg-status-act');
    bindCsv('cfg-csv-exercices', 'exercicesCsv', 'cfg-status-exo');

    // Collecte des champs
    const collectForm = () => {
        data.prenom = document.getElementById('cfg-prenom').value.trim();
        data.secrets.ai_provider = document.getElementById('cfg-provider').value;
        data.secrets.gemini_api_key = document.getElementById('cfg-gemini-key').value.trim();
        data.secrets.groq_api_key = document.getElementById('cfg-groq-key').value.trim();

        const newContacts = [];
        contactsContainer.querySelectorAll('.contact-edit-row').forEach(row => {
            const nom = row.querySelector('.c-nom').value.trim();
            const tel = row.querySelector('.c-tel').value.trim();
            if (nom) newContacts.push({ nom, tel, couleur: row.dataset.couleur, ico: row.dataset.ico });
        });
        data.contacts = newContacts;
        return data;
    };

    // Bouton Enregistrer
    document.getElementById('btn-save-config').onclick = () => {
        const finalData = collectForm();
        if (!finalData.prenom || !finalData.secrets.gemini_api_key) {
            alert('Veuillez renseigner au moins le prénom et la clé API Gemini.');
            return;
        }
        saveLocalConfig(finalData);
        location.reload(); // Redémarre proprement avec les nouveaux réglages
    };

    // Bouton Export
    document.getElementById('btn-export-config').onclick = () => {
        const finalData = collectForm();
        const blob = new Blob([JSON.stringify(finalData, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `elvy-config-${finalData.prenom || 'senior'}.json`;
        a.click();
    };

    // Bouton Fermer (sans sauvegarder)
    btnFermer.onclick = () => {
        ecranConfig.classList.add('hidden');
        ecranPrincipal.classList.remove('hidden');
    };
}


// --- Utilitaires de normalisation vocale ---
function sansAccents(texte) {
    return texte.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function extraireMotsSansAccent(texte) {
    const stopWords = new Set(['le', 'la', 'les', 'de', 'du', 'des', 'un', 'une', 'au', 'aux', 'et', 'a', 'en', 'court']);
    const mots = new Set();
    for (const mot of sansAccents(texte).replace(/'/g, ' ').split(/\s+/)) {
        const clean = mot.replace(/[^a-z]/g, '');
        if (clean.length >= 3 && !stopWords.has(clean)) {
            mots.add(clean);
        }
    }
    return mots;
}

function nettoyerLabelActivite(aid) {
    let nom = aid.split('@')[0].trim();
    if (nom.includes('·')) {
        nom = nom.split('·')[1].trim();
    }
    return nom;
}

function extraireMotsCles(proposals) {
    return proposals.map((p, i) => {
        const noms = (p.activity_ids || []).map(nettoyerLabelActivite);
        const label = noms.join(' + ');
        const mots = new Set();
        for (const nom of noms) {
            for (const m of extraireMotsSansAccent(nom)) mots.add(m);
        }
        return { index: String(i + 1), label, keywords: mots };
    });
}

function trouverChoixParMotCle(raw, choixInfos) {
    const motsDit = new Set(sansAccents(raw).replace(/'/g, ' ').split(/\s+/));
    for (const c of choixInfos) {
        if (sansAccents(raw).includes(sansAccents(c.label))) return c.index;
        for (const kw of c.keywords) {
            if (motsDit.has(kw)) return c.index;
        }
    }
    return null;
}

// --- Pont GUI <-> Boucle Scheduler ---
class GuiBridgeContext extends PluginContext {
    constructor(uiCallbacks, options) {
        super(options);
        this.ui = uiCallbacks;
        this._resolveInput = null;
    }

    async say(text, opts = {}) {
        this.ui.setMessage(text);
        await super.say(text, opts);
    }

    ask() {
        console.log('[UI] ⏳ En attente de réponse utilisateur (bouton ou voix)...');
        return new Promise((resolve) => {
            this._resolveInput = (val) => {
                console.log(`[UI] ✅ Réponse reçue par le moteur : "${val}"`);
                this._resolveInput = null;
                resolve(val);
            };
        });
    }

    pushInput(value) {
        console.log(`[UI] Bouton/Voix envoie : "${value}" (attente active = ${!!this._resolveInput})`);
        if (this._resolveInput) {
            this._resolveInput(value);
        } else {
            const v = value.toLowerCase();
            if (['stop', 'pause', 'resume', 'next', 'repeat'].includes(v)) {
                this.triggerInterrupt(v);
            }
        }
    }
}


// --- Démarrage de l'application ---
async function initApp() {

    // 0. Vérification de la configuration locale (Onboarding)
    const localCfg = getLocalConfig();
    if (!localCfg || !localCfg.secrets?.gemini_api_key) {
        ouvrirEcranConfig(true);
        return; // Stoppe le démarrage tant que l'onboarding n'est pas rempli
    }
    
    const doTest = true; // Active la barre [t] +1h, [m]atin, [r]eset

    console.log('[BOOT 1] Début initApp');  

    // Chargement optionnel de scheduler_config.json
    let cfg = {};
    try {
        const res = await fetch('./scheduler_config.json', { cache: 'no-cache' });
        if (res.ok) cfg = await res.json();
    } catch {}
    console.log('[BOOT 2] Config chargée');

    const clock = new AssistantClock({
        mode: doTest ? 'demo' : 'realtime',
        quietHours: cfg.scheduler?.quiet_hours || new Array(22, 7)
    });

    const brain = new AIBrain();
    await brain.init();
    console.log('[BOOT 3] AIBrain prêt');

    // injecte les secrets locaux (écrase secrets.json)
    brain.secrets = { ...brain.secrets, ...localCfg.secrets };

    // Dans la barre de simulation, branchez le bouton ⚙️ avec mot de passe "123"
    document.getElementById('btn-ouvrir-config')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const pwd = window.prompt("Mot de passe configuration :");
        if (pwd === "123") {
            ouvrirEcranConfig(false);
        } else if (pwd !== null) {
            alert("Mot de passe incorrect.");
        }
    });
    console.log('[BOOT 3bis] bouton config');

    // Dans la section Écran 2 : Contacts & Appels -> utilise localCfg.contacts
    const listeContactsEl = document.getElementById('liste-contacts');
    const contactsActifs = (localCfg.contacts && localCfg.contacts.length > 0) ? localCfg.contacts : CONTACTS;
    for (const c of contactsActifs) {
        const btn = document.createElement('button');
        btn.className = 'btn btn-contact';
        btn.style.backgroundColor = c.couleur || '#1D4ED8';
        btn.innerHTML = `<span>${c.ico || '👤'}</span><span>${c.nom}</span>`;
        attachFlash(btn, () => {
            fermerEcranAppel(`📞 Appel vers ${c.nom}...`);
            if (c.tel) window.location.href = `tel:${c.tel}`;
        });
        listeContactsEl.appendChild(btn);
    }

    // Et pour le prénom :
    const userName = localCfg.prenom || cfg.user?.first_name || 'Philippe';


    const audio = new AudioIO({ enabled: true, lang: 'fr-FR' });
    const sched = new SchedulerEngine({ clock, brain, config: cfg });
    await sched.init();
    console.log('[BOOT 4] Scheduler prêt');

    // Références DOM
    const appShell = document.getElementById('app-shell');
    const ecranPrincipal = document.getElementById('ecran-principal');
    const ecranAppels = document.getElementById('ecran-appels');
    const heureTxt = document.getElementById('heure-txt');
    const meteoIco = document.getElementById('meteo-ico');
    const meteoTxt = document.getElementById('meteo-txt');
    const statutBox = document.getElementById('statut-box');
    const zoneReponses = document.getElementById('zone-reponses');
    const btnParler = document.getElementById('btn-parler');
    const iconeParler = document.getElementById('icone-parler');
    const texteParler = document.getElementById('texte-parler');
    const btnPause = document.getElementById('btn-pause');
    const barreTest = document.getElementById('barre-test');

    if (!doTest) barreTest.classList.add('hidden');

    const etat = {
        ecouteActive: false,
        mediaEnCours: false,
        enPause: false,
        ecranAppel: false
    };

    const ctx = new GuiBridgeContext(
        { setMessage: (txt) => { statutBox.textContent = txt; } },
        { audio, brain, clock, state: sched.state, profile: sched.profile }
    );

    // Effet flash blanc sur les boutons tactiles
    function attachFlash(btn, callback) {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            audio.unlockAudio();
            audio.beep('tic', 0.08, 0.2);
            btn.classList.add('flash');
            setTimeout(() => btn.classList.remove('flash'), 180);
            callback();
        });
    }

    // --- Mise à jour Dashboard ---
    async function majDashboard() {
        const now = clock.now();
        const w = await sched.getWeather();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        const dateStr = now.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' });

        heureTxt.textContent = `${hh}:${mm}`;
        meteoIco.textContent = WEATHER_ICONS[w.condition] || '⛅';
        meteoTxt.textContent = `${dateStr} - ${w.temp_c}°C`;
    }

    // --- Modes de boutons dynamiques ---
    function modeBoutonsChoix(proposals) {
        zoneReponses.innerHTML = '';
        if (!proposals || proposals.length === 0) return [];

        const choixInfos = extraireMotsCles(proposals);
        for (const c of choixInfos) {
            const btn = document.createElement('button');
            btn.className = 'btn btn-choix';
            btn.textContent = `${c.index}. ${c.label}`;
            attachFlash(btn, () => ctx.pushInput(c.index));
            zoneReponses.appendChild(btn);
        }
        return choixInfos;
    }

    function modeBoutonsOuiNon() {
        zoneReponses.innerHTML = '';
        const row = document.createElement('div');
        row.className = 'row-oui-non';

        const btnOui = document.createElement('button');
        btnOui.className = 'btn';
        btnOui.style.backgroundColor = '#16A34A';
        btnOui.innerHTML = '✔ OUI';
        attachFlash(btnOui, () => ctx.pushInput('o'));

        const btnNon = document.createElement('button');
        btnNon.className = 'btn';
        btnNon.style.backgroundColor = '#DC2626';
        btnNon.innerHTML = '✖ NON';
        attachFlash(btnNon, () => ctx.pushInput('n'));

        row.append(btnOui, btnNon);
        zoneReponses.appendChild(row);
    }

    // --- Réglages (-, +, Expliquer) ---
    function actionPlusMoins(signe) {
        if (etat.mediaEnCours) {
            statutBox.textContent = `Volume ${signe} (dites 'vitesse' pour le débit)`;
        } else {
            statutBox.textContent = `Voulez-vous ${signe} fort le volume ou ${signe} vite la voix ?`;
        }
    }
    attachFlash(document.getElementById('btn-moins'), () => actionPlusMoins('moins'));
    attachFlash(document.getElementById('btn-plus'), () => actionPlusMoins('plus'));
    attachFlash(document.getElementById('btn-expliquer'), () => ctx.pushInput('explique'));

   // --- Flux (Pause/Continuer, Suivant, Stop) ---
    btnPause.addEventListener('click', (e) => {
        e.preventDefault();
        audio.unlockAudio();
        audio.beep('tic', 0.08, 0.2);

        etat.enPause = !etat.enPause;
        const action = etat.enPause ? 'pause' : 'resume';
        console.log(`[UI] Bouton Pause/Continuer -> action="${action}"`);

        if (etat.enPause) {
            btnPause.classList.add('active');
            btnPause.innerHTML = '▶ Continuer';
            appShell.classList.add('mode-pause');
        } else {
            btnPause.classList.remove('active');
            btnPause.innerHTML = '⏸ Pause';
            appShell.classList.remove('mode-pause');
        }
        ctx.pushInput(action);
    });

    attachFlash(document.getElementById('btn-suivant'), () => ctx.pushInput('suivant'));
    attachFlash(document.getElementById('btn-stop'), () => {
        audio.stop();
        ctx.pushInput('stop');
    });

    // --- Barre de simulation ---
    barreTest.querySelectorAll('button').forEach(btn => {
        attachFlash(btn, () => ctx.pushInput(btn.dataset.cmd));
    });
    // --- Bouton principal PARLER (STT) ---
    function setVisuelEcoute(actif) {
        etat.ecouteActive = actif;
        if (actif) {
            appShell.classList.add('mode-ecoute');
            btnParler.classList.add('pulsing');
            iconeParler.textContent = '〰️';
            texteParler.textContent = 'ÉCOUTE...';
        } else {
            appShell.classList.remove('mode-ecoute');
            btnParler.classList.remove('pulsing');
            iconeParler.textContent = '🎤';
            texteParler.textContent = 'PARLER';
        }
    }

    btnParler.addEventListener('pointerdown', async (e) => {
        e.preventDefault();
        audio.unlockAudio();

        if (etat.ecouteActive) {
            audio.stop();
            setVisuelEcoute(false);
            return;
        }

        audio.stop(); // Coupe le TTS si Elvy était en train de parler
        audio.beep('high', 0.12, 0.3);
        setVisuelEcoute(true);

        const texteDit = await audio.listenOnce({ timeout: 15000 });
        setVisuelEcoute(false);

        if (texteDit) {
            statutBox.textContent = `🎤 « ${texteDit} »`;
            ctx.pushInput(texteDit);
        }
    });

    // --- Écran 2 : Contacts & Appels ---
    const listeContactsEl = document.getElementById('liste-contacts');
    for (const c of CONTACTS) {
        const btn = document.createElement('button');
        btn.className = 'btn btn-contact';
        btn.style.backgroundColor = c.couleur;
        btn.innerHTML = `<span>${c.ico}</span><span>${c.nom}</span>`;
        attachFlash(btn, () => {
            fermerEcranAppel(`📞 Appel vers ${c.nom}...`);
            if (c.tel) window.location.href = `tel:${c.tel}`;
        });
        listeContactsEl.appendChild(btn);
    }

    function ouvrirEcranAppel() {
        etat.ecranAppel = true;
        audio.stop();
        setVisuelEcoute(false);
        appShell.classList.add('mode-ecoute');
        ecranPrincipal.classList.add('hidden');
        ecranAppels.classList.remove('hidden');
    }

    function fermerEcranAppel(message = "Retour à l'accueil") {
        etat.ecranAppel = false;
        ecranAppels.classList.add('hidden');
        ecranPrincipal.classList.remove('hidden');
        appShell.classList.remove('mode-ecoute');
        statutBox.textContent = message;
    }

    attachFlash(document.getElementById('btn-appel-nav'), ouvrirEcranAppel);
    attachFlash(document.getElementById('btn-annuler-appel'), () => fermerEcranAppel('Appel annulé.'));

    // --- Boucle principale du moteur ---
    const userName = cfg.user?.first_name || 'Philippe';
    await majDashboard();
    statutBox.textContent = `Bonjour ${userName}. Elvy est prêt.`;

    // --- Enregistrement des plugins (1 seule fois au démarrage) ---
    const logicPlugin = createLogicPlugin();
    const postePlugin = createPostePlugin();
    const exercicePlugin = createExercicePlugin();
    const plugins = {
        [logicPlugin.name]: logicPlugin,
        [postePlugin.name]: postePlugin,
        [exercicePlugin.name]: exercicePlugin
    };

    function findPlugin(word) {
        const w = (word || '').toLowerCase().trim();
        for (const [name, p] of Object.entries(plugins)) {
            if (w === name.toLowerCase() || (p.synonyms || new Array()).includes(w)) {
                return p;
            }
        }
        return null;
    }

    const WAKE_WORDS = ['elvi', 'elvy', 'elvis', 'helvy', 'elle vit', 'stp', "s'il te plaît"];
    function extraireCommandePlugin(rawText) {
        const clean = rawText.trim().replace(/^[,.;:!?]+|[,.;:!?]+$/g, '');
        for (const prefix of WAKE_WORDS) {
            const regex = new RegExp(`^${prefix}[,\\s]+(.+)$`, 'i');
            const match = clean.match(regex);
            if (match) return match[1].trim();
        }
        return null;
    }

    // Actualise l'horloge toutes les 30 secondes
    setInterval(majDashboard, 30000);

    while (true) {
        await majDashboard();

        // 1. Dialogues planifiés
        modeBoutonsOuiNon();
        if (await sched.checkDialogue(ctx)) {
            sched.saveAll();
            continue;
        }

        // 2. Tick Scheduler
        const proposals = await sched.tick(ctx);
        sched.saveAll();

        if (proposals.length > 0 && proposals[0].is_firing) {
            const fired = proposals[0].activities;
            modeBoutonsOuiNon();
            await ctx.say(`${userName}, c'est l'heure : ` + fired.map(a => a.name).join(', ') + '\nFait ?');
            const rep = await ctx.ask();
            if (rep.toLowerCase() !== 'n' && rep.toLowerCase() !== 'non') {
                for (const a of fired) {
                    sched.logEvent(a.name, 'accepted', null, a.tags);
                }
            }
            sched.saveAll();
            continue;
        }

        // 3. Affichage des choix avec mots-clés
        const choixInfos = modeBoutonsChoix(proposals);

        while (true) {
            const raw = (await ctx.ask()).trim();
            if (!raw) continue;

            let cmd = CMD_ALIASES[raw.toLowerCase()] || raw.toLowerCase();

            // Si l'utilisateur dit un mot-clé (ex: "oiseaux" ou "pâtisserie"), convertit en "1", "2" ou "3"
            if (proposals.length > 0 && !/^\d+$/.test(cmd)) {
                const idxTrouve = trouverChoixParMotCle(raw, choixInfos);
                if (idxTrouve) cmd = idxTrouve;
            }

            if (cmd === 't') { clock.advanceHours(1); break; }
            if (cmd === 'm') { clock.jumpToMorning(7); break; }
            if (cmd === 'd') { clock.advanceHours(24); break; }
            if (cmd === 'r') { clock.reset(); break; }

            if (proposals.length > 0 && /^\d+$/.test(cmd)) {
                const idx = parseInt(cmd, 10);
                if (idx >= 1 && idx <= proposals.length) {
                    const durH = await sched.acceptProposal(proposals[idx - 1], ctx);
                    clock.advanceHours(durH);
                    sched.saveAll();
                    break;
                }
            }

            // A. Plugin actif (session collante : LOGIC, quiz, jeu...)
            if (ctx.activePlugin) {
                const res = await ctx.activePlugin.handle(raw, null, ctx);
                if (res && res.message) await ctx.say(res.message);
                continue;
            }

             // B. Déclenchement par préfixe "Elvy / Elvi / STP" OU nom direct du plugin
            const cmdPlugin = extraireCommandePlugin(raw);
            const firstWord = raw.split(/\s+/).at(0);
            const directPlugin = !cmdPlugin ? findPlugin(firstWord) : null;

            if (cmdPlugin || directPlugin) {
                const parts = (cmdPlugin || raw).split(/\s+/);
                const plug = findPlugin(parts.at(0));
                if (!plug) {
                    await ctx.say(`Je ne connais pas ce jeu. Disponibles : ${Object.keys(plugins).join(', ')}`);
                    continue;
                }
                const verb = parts.at(1) || 'play';
                const param = parts.slice(2).join(' ') || null;
                const res = await plug.handle(verb, param, ctx);
                if (res && res.message) await ctx.say(res.message);
                continue;
            }

            // 4. Question libre à Elvy (AIBrain)
            const heureStr = `${String(clock.now().getHours()).padStart(2, '0')}h${String(clock.now().getMinutes()).padStart(2, '0')}`;
            const answer = await brain.askQuestion(raw, { heure: heureStr });
            await ctx.say(answer);
        }
    }
}

initApp();
