// ===== DICTIONARY MANAGER =====
class DictionaryManager {
    constructor() {
        this.words = [];
        this.currentSort = 'alphabetical';
        this.currentPartOfSpeech = 'all';
        this.currentStatus = 'all';
        this.currentLetter = 'all';
        this.lastFilteredIds = [];
        this.pageSize = 24;
        this.visibleWordCount = this.pageSize;
        this.autoSync = true;
        this.syncInterval = null;
        this.isSyncing = false;
        this.activeSaves = 0;
        this.pendingConfirmationActive = false;
        this.isRefreshingAllReferences = false;
        this.lastSaveError = '';
        this.lastSyncTime = null;
        this.pendingOperations = new Map();
        
        this.syncConfig = {
            apiUrl: window.DICTIONARY_API_URL || '/api'
        };
        
        // Initialize the app
        this.init();
    }
    
    async init() {
        console.log('🚀 Initializing Dictionary Manager...');
        
        // Setup event listeners
        this.setupEventListeners();
        
        // Setup theme
        this.setupTheme();
        
        // Start auto-sync
        this.startAutoSync();
        await this.syncFromRemote();
    }
    
    // ===== EVENT LISTENERS =====
    setupEventListeners() {
        // Theme toggle
        document.getElementById('themeToggle').addEventListener('click', () => this.toggleTheme());
        
        // AI Analysis
        document.getElementById('aiAnalyzeBtn').addEventListener('click', () => this.analyzeWord());
        document.getElementById('aiWordInput').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.analyzeWord();
        });
        document.querySelectorAll('[data-try-word]').forEach(chip => {
            chip.addEventListener('click', () => {
                const input = document.getElementById('aiWordInput');
                if (!input) return;
                input.value = chip.dataset.tryWord;
                this.analyzeWord();
            });
        });
        document.getElementById('shuffleSpotlightBtn')?.addEventListener('click', () => {
            this.renderSpotlight(true);
        });
        
        // Manual add buttons
        document.getElementById('manualAddBtn').addEventListener('click', () => this.showAddWordModal());
        document.getElementById('addWordBtn').addEventListener('click', () => this.showAddWordModal());
        document.getElementById('addFirstWord').addEventListener('click', () => this.showAddWordModal());
        document.getElementById('startAI').addEventListener('click', () => {
            document.getElementById('aiWordInput').focus();
        });
        
        // Export
        document.getElementById('exportBtn').addEventListener('click', () => this.exportDictionary());
        document.getElementById('refreshAllReferencesBtn').addEventListener('click', () => this.refreshAllReferences());
        
        // Search
        document.getElementById('searchInput').addEventListener('input', (e) => {
            this.visibleWordCount = this.pageSize;
            this.renderWordList(e.target.value);
        });

        document.getElementById('partOfSpeechFilter').addEventListener('change', (event) => {
            this.currentPartOfSpeech = event.target.value;
            this.visibleWordCount = this.pageSize;
            this.renderWordList();
        });
        document.getElementById('statusFilter').addEventListener('change', (event) => {
            this.currentStatus = event.target.value;
            this.visibleWordCount = this.pageSize;
            this.renderWordList();
        });
        document.getElementById('clearFiltersBtn').addEventListener('click', () => {
            document.getElementById('searchInput').value = '';
            this.currentPartOfSpeech = 'all';
            this.currentStatus = 'all';
            this.currentLetter = 'all';
            document.getElementById('partOfSpeechFilter').value = 'all';
            document.getElementById('statusFilter').value = 'all';
            this.visibleWordCount = this.pageSize;
            this.renderAlphaRibbon();
            this.renderWordList();
        });
        document.getElementById('sortWords').addEventListener('change', (event) => {
            this.currentSort = event.target.value;
            this.visibleWordCount = this.pageSize;
            this.renderWordList();
        });
        document.getElementById('loadMoreBtn').addEventListener('click', () => {
            this.visibleWordCount += this.pageSize;
            this.renderWordList();
        });
        
        // Modal close
        document.querySelectorAll('.modal-close').forEach(btn => {
            btn.addEventListener('click', function() {
                this.closest('.modal').classList.remove('active');
            });
        });
        
        // Close modal on backdrop click or Escape key
        document.getElementById('wordModal').addEventListener('click', (e) => {
            if (e.target.id === 'wordModal') {
                e.target.classList.remove('active');
            }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                const modal = document.getElementById('wordModal');
                if (modal && modal.classList.contains('active')) {
                    modal.classList.remove('active');
                }
            }
        });
    }
    
    // ===== REMOTE SYNC =====
    async syncFromRemote() {
        if (this.isSyncing) return;
        
        this.isSyncing = true;
        this.updateSyncStatus('syncing');
        
        try {
            console.log('🔄 Syncing dictionary from server...');

            const data = await this.fetchRemoteDictionary();
            let confirmedCount = 0;
            for (const [id, pending] of this.pendingOperations) {
                if (this.isOperationApplied(pending, data)) {
                    this.pendingOperations.delete(id);
                    confirmedCount++;
                }
            }

            this.words = this.applyPendingOperations(data.words);
            this.updateStats();
            this.renderWordList();
            this.lastSyncTime = new Date();
            this.updateSyncStatusFromState();
            if (confirmedCount > 0) {
                this.showToast(`${confirmedCount} change${confirmedCount === 1 ? '' : 's'} synced with GitHub.`, 'success');
            }
            console.log(`✅ Loaded ${data.words.length} words from server`);
            
        } catch (error) {
            console.error('❌ Failed to sync dictionary:', error);
            this.updateSyncStatus('error', error.message);
        } finally {
            this.isSyncing = false;
        }
    }

    async fetchRemoteDictionary() {
        const response = await fetch(`${this.syncConfig.apiUrl.replace(/\/$/, '')}/sync`, {
            cache: 'no-store',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            const result = await response.json().catch(() => ({}));
            throw new Error(result.error || `Dictionary load failed (${response.status})`);
        }

        const data = await response.json();
        if (!Array.isArray(data.words)) throw new Error('Remote dictionary has an invalid format');
        return data;
    }

    isOperationApplied(pending, data) {
        const operation = pending.operation;
        const processedIds = data.metadata?.processedRequestIds;
        if (Array.isArray(processedIds) && processedIds.includes(pending.requestId)) return true;

        const words = data.words;
        if (operation.operation === 'delete') {
            return !words.some(word => String(word.id) === String(operation.wordId)
                || (operation.wordText
                    && word.word.trim().toLocaleLowerCase() === operation.wordText.trim().toLocaleLowerCase()));
        }
        if (operation.operation === 'mastered') {
            const target = words.find(word => String(word.id) === String(operation.wordId)
                || (operation.wordText
                    && word.word.trim().toLocaleLowerCase() === operation.wordText.trim().toLocaleLowerCase()));
            return Boolean(target
                && target.mastered === operation.mastered
                && (!operation.updatedAt || target.updatedAt >= operation.updatedAt));
        }

        const targetKey = operation.word.word.trim().toLocaleLowerCase();
        const remoteWord = words.find(word => String(word.id) === String(operation.word.id)
            || word.word.trim().toLocaleLowerCase() === targetKey);
        if (!remoteWord) return false;
        if (String(remoteWord.id) === String(operation.word.id)) {
            return !operation.word.updatedAt || remoteWord.updatedAt >= operation.word.updatedAt;
        }

        const remoteSenseKeys = new Set(this.getWordSenses(remoteWord).map(sense =>
            `${sense.partOfSpeech.toLocaleLowerCase()}\u0000${sense.definition.trim().toLocaleLowerCase()}`
        ));
        const expectedSenses = this.getWordSenses(operation.word);
        const remoteResourceUrls = new Set((Array.isArray(remoteWord.relatedResources) ? remoteWord.relatedResources : [])
            .map(resource => resource.sourceUrl));
        const expectedResources = Array.isArray(operation.word.relatedResources)
            ? operation.word.relatedResources
            : [];
        const expectedLearningAids = operation.word.learningAids || {};
        const remoteLearningAids = remoteWord.learningAids || {};
        return expectedSenses.every(sense =>
            remoteSenseKeys.has(`${sense.partOfSpeech.toLocaleLowerCase()}\u0000${sense.definition.trim().toLocaleLowerCase()}`)
        ) && expectedResources.every(resource => remoteResourceUrls.has(resource.sourceUrl))
            && Object.entries(expectedLearningAids).every(([key, value]) => remoteLearningAids[key] === value) && (
            String(remoteWord.id) !== String(operation.word.id)
            || (remoteWord.mastered === operation.word.mastered
                && (!operation.word.updatedAt || remoteWord.updatedAt >= operation.word.updatedAt))
        );
    }

    applyPendingOperations(words) {
        let mergedWords = [...words];
        const pending = Array.from(this.pendingOperations.values())
            .sort((left, right) => left.enqueuedAt.localeCompare(right.enqueuedAt));
        for (const { operation } of pending) {
            if (operation.operation === 'delete') {
                mergedWords = mergedWords.filter(word => String(word.id) !== String(operation.wordId)
                    && !(operation.wordText
                        && word.word.trim().toLocaleLowerCase() === operation.wordText.trim().toLocaleLowerCase()));
            } else if (operation.operation === 'mastered') {
                mergedWords = mergedWords.map(word => {
                    if (String(word.id) !== String(operation.wordId)
                        && !(operation.wordText
                            && word.word.trim().toLocaleLowerCase() === operation.wordText.trim().toLocaleLowerCase())) {
                        return word;
                    }
                    return { ...word, mastered: operation.mastered, updatedAt: operation.updatedAt };
                });
            } else {
                const existing = mergedWords.find(word => String(word.id) === String(operation.word.id));
                if (existing) {
                    const updatedWord = {
                        ...operation.word,
                        createdAt: existing.createdAt || operation.word.createdAt,
                        mastered: operation.word.mastered === undefined
                            ? existing.mastered
                            : operation.word.mastered
                    };
                    mergedWords = mergedWords.filter(word => String(word.id) !== String(operation.word.id));
                    mergedWords = this.mergeWordEntries([...mergedWords, updatedWord]);
                    continue;
                }
                mergedWords = this.mergeWordEntries([...mergedWords, operation.word]);
            }
        }
        return this.mergeWordEntries(mergedWords);
    }

    getWordSenses(word) {
        const senses = Array.isArray(word.senses) && word.senses.length
            ? word.senses
            : [{
                definition: word.definition,
                partOfSpeech: word.partOfSpeech || 'unknown',
                examples: word.examples || [],
                synonyms: word.synonyms || [],
                antonyms: word.antonyms || [],
                sources: word.source ? [word.source] : [],
                sourceUrl: word.sourceUrl || ''
            }];
        return senses
            .filter(sense => sense && typeof sense.definition === 'string' && sense.definition.trim())
            .map(sense => ({
                ...sense,
                partOfSpeech: sense.partOfSpeech || word.partOfSpeech || 'unknown',
                examples: Array.isArray(sense.examples) ? sense.examples : [],
                synonyms: Array.isArray(sense.synonyms) ? sense.synonyms : [],
                antonyms: Array.isArray(sense.antonyms) ? sense.antonyms : [],
                sources: Array.isArray(sense.sources)
                    ? sense.sources
                    : (sense.source ? [sense.source] : [])
            }));
    }

    mergeWordEntries(words) {
        const merged = [];
        const positions = new Map();
        for (const word of words) {
            const key = word.word.trim().toLocaleLowerCase();
            const incoming = { ...word, senses: this.getWordSenses(word) };
            if (!positions.has(key)) {
                positions.set(key, merged.length);
                merged.push(incoming);
                continue;
            }

            const index = positions.get(key);
            const existing = merged[index];
            existing.senses = this.mergeSenseRecords([...existing.senses, ...incoming.senses]);
            existing.definition = existing.senses[0]?.definition || existing.definition;
            existing.partOfSpeech = existing.senses[0]?.partOfSpeech || existing.partOfSpeech;
            existing.examples = this.uniqueValues(existing.senses.flatMap(sense => sense.examples || []));
            existing.synonyms = this.uniqueValues(existing.senses.flatMap(sense => sense.synonyms || []));
            existing.antonyms = this.uniqueValues(existing.senses.flatMap(sense => sense.antonyms || []));
            existing.sources = this.uniqueValues(existing.senses.flatMap(sense => sense.sources || []));
            existing.mastered = String(existing.id) === String(incoming.id)
                ? incoming.mastered === true
                : existing.mastered === true || incoming.mastered === true;
            existing.baseForm = incoming.baseForm || existing.baseForm;
            existing.baseDefinition = incoming.baseDefinition || existing.baseDefinition;
            existing.pronunciation = existing.pronunciation || incoming.pronunciation;
            existing.relatedResources = this.mergeRelatedResources(
                existing.relatedResources || [],
                incoming.relatedResources || []
            );
            existing.learningAids = this.mergeLearningAids(
                existing.learningAids,
                incoming.learningAids
            );
        }
        return merged;
    }

    mergeRelatedResources(...groups) {
        const merged = [];
        const seen = new Set();
        for (const resource of groups.flat()) {
            if (!resource || typeof resource.sourceUrl !== 'string' || seen.has(resource.sourceUrl)) continue;
            seen.add(resource.sourceUrl);
            merged.push(resource);
            if (merged.length === 8) break;
        }
        return merged;
    }

    mergeLearningAids(existing, incoming) {
        const merged = {
            ...(existing && typeof existing === 'object' ? existing : {}),
            ...(incoming && typeof incoming === 'object' ? incoming : {})
        };
        const memoryHook = typeof merged.memoryHook === 'string' ? merged.memoryHook.trim().slice(0, 600) : '';
        const adLine = typeof merged.adLine === 'string' ? merged.adLine.trim().slice(0, 240) : '';
        return memoryHook || adLine ? { memoryHook, adLine } : undefined;
    }

    updateSyncStatusFromState() {
        const timedOutOperation = Array.from(this.pendingOperations.values()).find(pending => pending.errorMessage);
        if (this.activeSaves > 0) {
            this.updateSyncStatus('syncing');
        } else if (timedOutOperation) {
            this.updateSyncStatus('error', timedOutOperation.errorMessage);
        } else if (this.lastSaveError) {
            this.updateSyncStatus('error', this.lastSaveError);
        } else if (this.pendingOperations.size > 0) {
            this.updateSyncStatus('queued', 'Changes are saved in the GitHub queue.');
        } else {
            this.updateSyncStatus('synced');
        }
    }

    startPendingConfirmation() {
        if (this.pendingConfirmationActive) return;
        this.pendingConfirmationActive = true;

        const poll = async () => {
            try {
                while (this.pendingOperations.size > 0) {
                    await new Promise(resolve => setTimeout(resolve, 15000));
                    await this.syncFromRemote();
                    const now = Date.now();
                    for (const pending of this.pendingOperations.values()) {
                        if (!pending.errorMessage && now - pending.acceptedAt >= 7 * 60 * 1000) {
                            pending.errorMessage = 'This change is still saved in the GitHub queue, but has not been committed yet. The queue will retry automatically.';
                        }
                    }
                    this.updateSyncStatusFromState();
                }
            } finally {
                this.pendingConfirmationActive = false;
                if (this.pendingOperations.size > 0) this.startPendingConfirmation();
            }
        };
        poll();
    }
    
    mergeWithGitHubData(githubWords) {
        this.words = githubWords;
        this.updateStats();
        this.renderWordList();
    }
    
    async pushToGitHub(operation) {
        if (!this.syncConfig.apiUrl) throw new Error('Remote save endpoint is not configured');

        const response = await fetch(`${this.syncConfig.apiUrl.replace(/\/$/, '')}/sync`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(operation)
        });

        if (!response.ok) {
            const result = await response.json().catch(() => ({}));
            throw new Error(result.error || `Remote save failed (${response.status})`);
        }

        return response.json();
    }

    async saveRemoteOperation(operation, successMessage, options = {}) {
        this.activeSaves++;
        this.lastSaveError = '';
        this.updateSyncStatus('syncing');
        try {
            const receipt = await this.pushToGitHub(operation);
            const pendingId = receipt.requestId || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            this.pendingOperations.set(pendingId, {
                requestId: pendingId,
                operation,
                enqueuedAt: receipt.enqueuedAt || new Date().toISOString(),
                acceptedAt: Date.now(),
                errorMessage: ''
            });
            if (!options.deferRender) {
                this.words = this.applyPendingOperations(this.words);
                this.updateStats();
                this.renderWordList();
            }
            this.updateSyncStatusFromState();
            if (!options.quiet) {
                this.showToast(
                    receipt.workerNotified === false
                        ? `${successMessage}. It is saved in the durable queue; the scheduled worker will pick it up.`
                        : successMessage,
                    'info'
                );
            }
            this.startPendingConfirmation();
            return true;
        } catch (error) {
            console.error('Remote save failed:', error);
            this.lastSaveError = error.message;
            this.updateSyncStatus('error', error.message);
            if (!options.quiet) this.showToast(error.message, 'error');
            return false;
        } finally {
            this.activeSaves--;
            this.updateSyncStatusFromState();
        }
    }
    
    // ===== AUTO-SYNC SYSTEM =====
    startAutoSync() {
        // Pull changes from GitHub every 60 seconds
        this.syncInterval = setInterval(() => {
            this.syncFromRemote();
        }, 60 * 1000);
        window.addEventListener('focus', () => this.syncFromRemote());
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) this.syncFromRemote();
        });
        
        console.log('🔁 Auto-pull started');
    }
    
    // ===== SYNC INDICATOR =====
    updateSyncStatus(status, detail = '') {
        const indicator = document.getElementById('syncStatus');
        if (!indicator) return;

        const syncedAt = this.lastSyncTime
            ? this.lastSyncTime.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
            : '';
        const statusConfig = {
            syncing: { icon: 'fa-sync-alt fa-spin', text: 'Checking sync...', color: 'var(--warning)' },
            synced: {
                icon: 'fa-check-circle',
                text: syncedAt ? `Synced with GitHub · ${syncedAt}` : 'Synced with GitHub',
                color: 'var(--success)'
            },
            queued: { icon: 'fa-clock', text: 'Commit queued', color: 'var(--warning)' },
            error: { icon: 'fa-exclamation-circle', text: 'Sync error', color: 'var(--danger)' }
        };
        
        const config = statusConfig[status] || statusConfig.synced;
        indicator.innerHTML = `<i class="fas ${config.icon}"></i> ${config.text}`;
        indicator.style.color = config.color;
        indicator.title = detail;
    }

    // ===== WORD ANALYSIS =====
    async analyzeWord() {
        const wordInput = document.getElementById('aiWordInput');
        const word = wordInput.value.trim();
        
        if (!word) {
            this.showToast('Please enter a word', 'error');
            return;
        }
        
        const resultDiv = document.getElementById('aiResult');
        resultDiv.innerHTML = '<div style="text-align: center; padding: 20px;"><i class="fas fa-spinner fa-spin"></i> Analyzing...</div>';
        resultDiv.classList.add('active');
        this.revealResult(resultDiv);
        
        try {
            const wordData = await this.analyzeWithDictionaryAPI(word) || {
                word,
                definition: '',
                partOfSpeech: 'unknown',
                pronunciation: '',
                examples: [],
                synonyms: [],
                antonyms: [],
                source: 'AI-generated',
                senses: []
            };
            const relatedResourcesPromise = this.fetchRelatedResources(wordData.word, wordData.baseForm);
            try {
                const enrichment = await this.enrichWithGemini(wordData);
                if (enrichment.enabled) wordData.ai = enrichment.result;
                else wordData.aiMessage = enrichment.reason;
            } catch (error) {
                console.error('AI enrichment failed:', error);
                wordData.aiError = error.message;
            }
            const relatedResources = await relatedResourcesPromise;
            wordData.relatedResources = relatedResources.items;
            wordData.relatedResourceErrors = relatedResources.errors;

            if (!wordData.senses.length && !wordData.ai) {
                const aiStatus = wordData.aiError || wordData.aiMessage;
                throw new Error(
                    `No definition was found in the available dictionary sources.${aiStatus ? ` ${aiStatus}` : ''}`
                );
            }
            if (!wordData.definition && wordData.ai) {
                wordData.definition = wordData.ai.explanation;
                wordData.partOfSpeech = wordData.ai.partOfSpeech || 'unknown';
            }
            this.showAIResult(wordData);
        } catch (error) {
            console.error('Analysis failed:', error);
            resultDiv.replaceChildren();
            const message = document.createElement('p');
            message.className = 'ai-note is-error';
            message.textContent = error.message;
            resultDiv.appendChild(message);

            const actions = document.createElement('div');
            actions.className = 'ai-fallback-actions';

            const addButton = document.createElement('button');
            addButton.className = 'btn btn-primary';
            addButton.type = 'button';
            addButton.innerHTML = '<i class="fas fa-plus" aria-hidden="true"></i> Add Manually';
            addButton.addEventListener('click', () => this.showAddWordModal(word));
            actions.appendChild(addButton);

            const searchLink = document.createElement('a');
            searchLink.className = 'btn btn-outline';
            searchLink.href = `https://www.google.com/search?q=${encodeURIComponent(`define ${word}`)}`;
            searchLink.target = '_blank';
            searchLink.rel = 'noopener noreferrer';
            searchLink.textContent = 'Search Google';
            actions.appendChild(searchLink);

            resultDiv.appendChild(actions);
        }
    }
    
    async analyzeWithDictionaryAPI(word) {
        const [dictionaryData, wiktionarySenses] = await Promise.all([
            this.fetchDictionaryApiData(word),
            this.fetchWiktionarySenses(word)
        ]);
        const senses = this.mergeSenseRecords([...dictionaryData.senses, ...wiktionarySenses]).slice(0, 15);
        if (!senses.length) return null;

        const related = globalThis.WordExtras
            ? await globalThis.WordExtras.fetchSynonymsAndAntonyms(word)
            : { synonyms: [], antonyms: [] };
        if (related.synonyms.length || related.antonyms.length) {
            const primary = senses[0];
            primary.synonyms = this.uniqueValues([...(primary.synonyms || []), ...related.synonyms]).slice(0, 20);
            primary.antonyms = this.uniqueValues([...(primary.antonyms || []), ...related.antonyms]).slice(0, 20);
            primary.sources = this.uniqueValues([...(primary.sources || []), 'Datamuse']).slice(0, 8);
        }

        const result = {
            word,
            definition: senses[0].definition,
            partOfSpeech: senses[0].partOfSpeech,
            pronunciation: dictionaryData.pronunciation || '',
            examples: this.uniqueValues(senses.flatMap(sense => sense.examples)).slice(0, 20),
            synonyms: this.uniqueValues(senses.flatMap(sense => sense.synonyms)).slice(0, 20),
            antonyms: this.uniqueValues(senses.flatMap(sense => sense.antonyms)).slice(0, 20),
            source: 'Dictionary sources',
            senses
        };

        for (const candidate of this.getBaseFormCandidates(word)) {
            const baseData = await this.fetchDictionaryApiData(candidate);
            if (baseData.senses.length) {
                result.baseForm = candidate;
                result.baseDefinition = baseData.senses[0].definition;
                break;
            }
        }
        return result;
    }

    uniqueValues(values) {
        const seen = new Set();
        return values.filter(value => {
            if (typeof value !== 'string' || !value.trim()) return false;
            const key = value.trim().toLocaleLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    mergeSenseRecords(senses) {
        const merged = [];
        const positions = new Map();
        for (const sense of senses) {
            const key = `${String(sense.partOfSpeech || 'unknown').toLocaleLowerCase()}\u0000${sense.definition.trim().toLocaleLowerCase()}`;
            if (!positions.has(key)) {
                positions.set(key, merged.length);
                merged.push({
                    ...sense,
                    examples: this.uniqueValues(sense.examples).slice(0, 20),
                    synonyms: this.uniqueValues(sense.synonyms).slice(0, 20),
                    antonyms: this.uniqueValues(sense.antonyms).slice(0, 20),
                    sources: this.uniqueValues(sense.sources).slice(0, 8)
                });
                continue;
            }

            const existing = merged[positions.get(key)];
            for (const field of ['examples', 'synonyms', 'antonyms', 'sources']) {
                const limit = field === 'sources' ? 8 : 20;
                existing[field] = this.uniqueValues([...existing[field], ...sense[field]]).slice(0, limit);
            }
            if (!existing.sourceUrl && sense.sourceUrl) existing.sourceUrl = sense.sourceUrl;
        }
        return merged;
    }

    async fetchDictionaryApiData(word) {
        try {
            const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
            if (!response.ok) return { senses: [], pronunciation: '' };
            const entries = await response.json();
            const senses = [];
            let pronunciation = '';
            for (const entry of entries) {
                pronunciation = pronunciation || entry.phonetic
                    || entry.phonetics?.find(phonetic => phonetic.text)?.text
                    || '';
                for (const meaning of entry.meanings || []) {
                    for (const definition of meaning.definitions || []) {
                        if (!definition.definition) continue;
                        senses.push({
                            definition: definition.definition,
                            partOfSpeech: meaning.partOfSpeech || 'unknown',
                            examples: definition.example ? [definition.example] : [],
                            synonyms: (definition.synonyms || []).slice(0, 20),
                            antonyms: (definition.antonyms || []).slice(0, 20),
                            sources: ['Free Dictionary'],
                            sourceUrl: 'https://dictionaryapi.dev/'
                        });
                    }
                }
            }
            return { senses: senses.slice(0, 12), pronunciation };
        } catch (error) {
            console.error('Free Dictionary lookup failed:', error);
            return { senses: [], pronunciation: '' };
        }
    }

    async fetchWiktionarySenses(word) {
        try {
            const response = await fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`);
            if (!response.ok) return [];
            const data = await response.json();
            const senses = [];
            for (const [partOfSpeech, definitions] of Object.entries(data)) {
                if (!Array.isArray(definitions)) continue;
                for (const definition of definitions) {
                    if (!definition.definition) continue;
                    senses.push({
                        definition: definition.definition,
                        partOfSpeech,
                        examples: (definition.examples || [])
                            .map(example => typeof example === 'string' ? example : example.text)
                            .filter(Boolean)
                            .slice(0, 20),
                        synonyms: [],
                        antonyms: [],
                        sources: ['Wiktionary'],
                        sourceUrl: `https://en.wiktionary.org/wiki/${encodeURIComponent(word.replace(/\s+/g, '_'))}`
                    });
                }
            }
            return senses.slice(0, 12);
        } catch (error) {
            console.error('Wiktionary lookup failed:', error);
            return [];
        }
    }

    async fetchPublicJson(url, sourceName) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        try {
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok) throw new Error(`${sourceName} returned ${response.status}`);
            return await response.json();
        } catch (error) {
            if (error.name === 'AbortError') throw new Error(`${sourceName} lookup timed out`);
            throw error;
        } finally {
            clearTimeout(timeout);
        }
    }

    plainText(value) {
        if (typeof value !== 'string' || !value) return '';
        return new DOMParser().parseFromString(value, 'text/html').body.textContent
            .replace(/\s+/g, ' ')
            .trim();
    }

    async fetchRelatedResources(word, baseForm = '') {
        const lookups = await Promise.allSettled([
            this.fetchWiktionaryPhrases(word, baseForm),
            this.fetchWikiquoteReferences(word),
            this.fetchWikimediaImages(word)
        ]);
        const items = [];
        const errors = [];
        for (const [index, result] of lookups.entries()) {
            if (result.status === 'fulfilled') {
                items.push(...result.value);
            } else {
                const sourceNames = ['Wiktionary phrases', 'Wikiquote', 'Wikimedia Commons'];
                console.warn(`${sourceNames[index]} lookup failed:`, result.reason);
                errors.push(sourceNames[index]);
            }
        }
        const seen = new Set();
        const uniqueItems = items.filter(item => {
                if (!item.sourceUrl || seen.has(item.sourceUrl)) return false;
                seen.add(item.sourceUrl);
                return true;
            });
        const selectedItems = [
            ...uniqueItems.filter(item => item.type === 'phrase').slice(0, 3),
            ...uniqueItems.filter(item => item.type === 'proverb').slice(0, 2),
            ...uniqueItems.filter(item => item.type === 'film').slice(0, 2),
            ...uniqueItems.filter(item => item.type === 'media').slice(0, 1)
        ];
        return {
            items: selectedItems.slice(0, 8),
            errors
        };
    }

    async fetchWiktionaryPhrases(word, baseForm) {
        const searchTerm = String(word || '').trim().slice(0, 100);
        if (!searchTerm) return [];
        const searchUrl = `https://en.wiktionary.org/w/rest.php/v1/search/page?q=${encodeURIComponent(`${searchTerm} idioms`)}&limit=8`;
        const searchData = await this.fetchPublicJson(searchUrl, 'Wiktionary');
        const candidates = (searchData.pages || [])
            .filter(page => typeof page.title === 'string'
                && page.title.trim().split(/\s+/).length > 1
                && page.title.toLocaleLowerCase() !== searchTerm.toLocaleLowerCase())
            .slice(0, 6);
        const definitions = await Promise.allSettled(candidates.map(async page => {
            const title = page.title.trim().replace(/\s+/g, '_');
            const url = `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(title)}`;
            const data = await this.fetchPublicJson(url, 'Wiktionary');
            const english = data.en || [];
            const targetForms = [searchTerm, baseForm]
                .filter(value => typeof value === 'string' && value.trim())
                .map(value => value.trim().toLocaleLowerCase());
            const senses = english.flatMap(entry => (entry.definitions || []).map(definition => ({
                partOfSpeech: entry.partOfSpeech || '',
                definition: this.plainText(definition.definition)
            })));
            const relevant = senses.find(sense =>
                targetForms.some(form => new RegExp(`\\b${form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(sense.definition))
            );
            if (!relevant || !relevant.definition) return null;
            return {
                type: 'phrase',
                title: page.title.trim().slice(0, 200),
                description: relevant.definition.slice(0, 500),
                source: 'Wiktionary',
                sourceUrl: `https://en.wiktionary.org/wiki/${encodeURIComponent(title)}`
            };
        }));
        if (candidates.length && definitions.every(result => result.status === 'rejected')) {
            throw new Error('Wiktionary phrase definitions are unavailable');
        }
        return definitions
            .filter(result => result.status === 'fulfilled' && result.value)
            .map(result => result.value)
            .slice(0, 3);
    }

    async fetchWikiquoteReferences(word) {
        const searchTerm = String(word || '').trim().slice(0, 100);
        if (!searchTerm) return [];
        const requests = [
            {
                type: 'film',
                url: `https://en.wikiquote.org/w/rest.php/v1/search/page?q=${encodeURIComponent(searchTerm)}&limit=6`
            },
            {
                type: 'proverb',
                url: `https://en.wikiquote.org/w/rest.php/v1/search/page?q=${encodeURIComponent(`${searchTerm} proverb idiom`)}&limit=6`
            }
        ];
        const responses = await Promise.allSettled(requests.map(request =>
            this.fetchPublicJson(request.url, 'Wikiquote')
        ));
        if (responses.every(result => result.status === 'rejected')) {
            throw new Error('Wikiquote searches are unavailable');
        }
        const resources = [];
        responses.forEach((result, index) => {
            if (result.status !== 'fulfilled') return;
            const type = requests[index].type;
            for (const page of result.value.pages || []) {
                const title = typeof page.title === 'string' ? page.title.trim() : '';
                const description = typeof page.description === 'string'
                    ? this.plainText(page.description)
                    : '';
                if (!title || !page.key) continue;
                if (type === 'film') {
                    if (!/(film|movie|television|tv series|animated short|motion picture)/i.test(`${title} ${description}`)) continue;
                    resources.push({
                        type: 'film',
                        title: title.slice(0, 200),
                        description: (description || 'Film or television page with related cultural context.').slice(0, 300),
                        source: 'Wikiquote',
                        sourceUrl: `https://en.wikiquote.org/wiki/${encodeURIComponent(page.key)}`
                    });
                } else if (/(proverb|idiom|saying|phrase)/i.test(title)) {
                    resources.push({
                        type: 'proverb',
                        title: title.slice(0, 200),
                        description: (description && !/list article/i.test(description)
                            ? description
                            : 'A sourced collection of traditional sayings; check the page for entries related to this word.').slice(0, 300),
                        source: 'Wikiquote',
                        sourceUrl: `https://en.wikiquote.org/wiki/${encodeURIComponent(page.key)}`
                    });
                }
            }
        });
        return resources.slice(0, 5);
    }

    async fetchWikimediaImages(word) {
        const searchTerm = String(word || '').trim().slice(0, 100);
        if (!searchTerm) return [];
        const params = new URLSearchParams({
            action: 'query',
            generator: 'search',
            gsrsearch: searchTerm,
            gsrnamespace: '6',
            gsrlimit: '8',
            prop: 'imageinfo',
            iiprop: 'url|mime|extmetadata',
            iiurlwidth: '640',
            format: 'json',
            formatversion: '2',
            origin: '*'
        });
        const data = await this.fetchPublicJson(
            `https://commons.wikimedia.org/w/api.php?${params}`,
            'Wikimedia Commons'
        );
        const pages = Array.isArray(data.query?.pages) ? data.query.pages : [];
        for (const page of pages) {
            const image = page.imageinfo?.[0];
            const metadata = image?.extmetadata || {};
            if (!image?.mime?.startsWith('image/') || image.mime === 'image/gif') continue;
            const license = this.plainText(metadata.LicenseShortName?.value || '');
            const restrictions = this.plainText(metadata.Restrictions?.value || '');
            const isCreativeCommons = /creative commons|cc\s*[-]?by|cc0/i.test(license)
                && !/non.?commercial|no.?derivatives|cc.?by.?nc|cc.?by.?nd/i.test(license);
            const isPublicDomain = /public domain/i.test(license)
                && metadata.Copyrighted?.value === 'False';
            const sourceUrl = image?.descriptionurl || '';
            const imageUrl = image?.thumburl || '';
            const artist = this.plainText(metadata.Artist?.value || metadata.Credit?.value || '');
            const licenseUrl = metadata.LicenseUrl?.value || '';
            const safeImageUrl = this.getSafeExternalUrl(imageUrl, ['thumb.wikimedia.org', 'upload.wikimedia.org']);
            const safeSourceUrl = this.getSafeExternalUrl(sourceUrl, ['commons.wikimedia.org']);
            if ((!isCreativeCommons && !isPublicDomain)
                || restrictions
                || !safeImageUrl
                || !safeSourceUrl
                || !license) continue;
            return [{
                type: 'media',
                title: String(page.title || '').replace(/^File:/i, '').slice(0, 200),
                description: this.plainText(metadata.ImageDescription?.value || '').slice(0, 300),
                source: 'Wikimedia Commons',
                sourceUrl: safeSourceUrl,
                imageUrl: safeImageUrl,
                artist: artist.slice(0, 180),
                license: license.slice(0, 100),
                licenseUrl: this.getSafeExternalUrl(licenseUrl, ['creativecommons.org']) || ''
            }];
        }
        return [];
    }

    getSafeExternalUrl(value, allowedHosts) {
        if (typeof value !== 'string' || value.length > 2048) return '';
        try {
            const url = new URL(value);
            return url.protocol === 'https:' && allowedHosts.includes(url.hostname) ? url.href : '';
        } catch {
            return '';
        }
    }

    getBaseFormCandidates(word) {
        const normalized = word.toLocaleLowerCase();
        const candidates = [];
        const add = candidate => {
            if (candidate && candidate !== normalized && !candidates.includes(candidate)) candidates.push(candidate);
        };

        if (normalized.endsWith('ying') && normalized.length > 4) {
            add(normalized.slice(0, -3));
            add(`${normalized.slice(0, -4)}ie`);
        }
        if (normalized.endsWith('ing') && normalized.length > 4) {
            const stem = normalized.slice(0, -3);
            if (/([b-df-hj-np-tv-z])\1$/i.test(stem)) add(stem.slice(0, -1));
            add(`${stem}e`);
            add(stem);
        }
        if (normalized.endsWith('ied') && normalized.length > 4) {
            add(`${normalized.slice(0, -3)}y`);
        }
        if (normalized.endsWith('ed') && normalized.length > 3) {
            const stem = normalized.slice(0, -2);
            if (/([b-df-hj-np-tv-z])\1$/i.test(stem)) add(stem.slice(0, -1));
            add(stem);
            add(`${stem}e`);
        }
        if (normalized.endsWith('ies') && normalized.length > 4) add(`${normalized.slice(0, -3)}y`);
        if (normalized.endsWith('es') && normalized.length > 3) {
            add(normalized.slice(0, -2));
            add(normalized.slice(0, -1));
        }
        if (normalized.endsWith('s') && normalized.length > 2) add(normalized.slice(0, -1));
        return candidates.slice(0, 3);
    }

    async enrichWithGemini(wordData) {
        const response = await fetch(`${this.syncConfig.apiUrl.replace(/\/$/, '')}/enrich`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                word: wordData.word,
                senses: wordData.senses.slice(0, 8)
            })
        });
        if (!response.ok) {
            const result = await response.json().catch(() => ({}));
            throw new Error(result.error || `AI enrichment failed (${response.status})`);
        }
        return response.json();
    }

    async generateLearningAids(wordData) {
        try {
            const enrichment = await this.enrichWithGemini({
                word: wordData.word,
                senses: this.getWordSenses(wordData).slice(0, 8)
            });
            if (!enrichment.enabled) return { learningAids: null, message: enrichment.reason };
            return {
                learningAids: this.getLearningAids(enrichment.result),
                message: ''
            };
        } catch (error) {
            console.error('AI learning aid generation failed:', error);
            return { learningAids: null, message: 'AI memory aids are unavailable right now.' };
        }
    }

    getLearningAids(value) {
        if (!value || typeof value !== 'object') return null;
        const memoryHook = typeof value.memoryHook === 'string' ? value.memoryHook.trim().slice(0, 600) : '';
        const adLine = typeof value.adLine === 'string' ? value.adLine.trim().slice(0, 240) : '';
        return memoryHook || adLine ? { memoryHook, adLine } : null;
    }

    renderLearningAids(value) {
        const learningAids = this.getLearningAids(value);
        if (!learningAids) return '';
        const escape = text => this.escapeHtml(text);
        return `
            <section class="learning-aids" aria-label="Original AI learning aids">
                <h3><i class="fas fa-lightbulb" aria-hidden="true"></i> Make it memorable</h3>
                <div class="learning-aid-grid">
                    ${learningAids.memoryHook ? `
                        <div class="learning-aid">
                            <span class="related-resource-type">Original memory scene</span>
                            <p>${escape(learningAids.memoryHook)}</p>
                        </div>
                    ` : ''}
                    ${learningAids.adLine ? `
                        <div class="learning-aid">
                            <span class="related-resource-type">Original ad line</span>
                            <p>${escape(learningAids.adLine)}</p>
                        </div>
                    ` : ''}
                </div>
                <small>AI-created examples, not dialogue or copy from a real film or advertisement.</small>
            </section>
        `;
    }

    revealResult(element) {
        const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        requestAnimationFrame(() => {
            element.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
            element.focus({ preventScroll: true });
        });
    }

    renderFilmQuotes(word) {
        const text = typeof word === 'string' ? word.trim() : '';
        if (!text) return '';
        return `
            <section class="film-quotes" data-word="${this.escapeHtml(text)}" aria-label="Film, TV and anime quotes">
                <div class="related-resources-heading">
                    <div>
                        <h3><i class="fas fa-clapperboard" aria-hidden="true"></i> In films, TV &amp; anime</h3>
                        <p>Every quote excerpt found that uses this word, with the title it comes from.</p>
                    </div>
                </div>
            </section>
        `;
    }

    renderWordExtras(word) {
        const text = typeof word === 'string' ? word.trim() : '';
        if (!text) return '';
        return `
            <section class="word-extras" data-word="${this.escapeHtml(text)}" aria-label="More about this word">
                <div class="related-resources-heading">
                    <div>
                        <h3><i class="fas fa-layer-group" aria-hidden="true"></i> Go deeper</h3>
                        <p>Related words, real sentences, etymology, and open-licence videos, SVGs and GIFs.</p>
                    </div>
                </div>
            </section>
        `;
    }

    renderRelatedResources(resources = [], errors = []) {
        const escape = value => this.escapeHtml(value);
        const sourceHosts = {
            Wiktionary: ['en.wiktionary.org'],
            Wikiquote: ['en.wikiquote.org'],
            'Wikimedia Commons': ['commons.wikimedia.org']
        };
        const labels = {
            phrase: 'Idioms & phrases',
            proverb: 'Proverb collection',
            film: 'Film & television',
            media: 'Open-license image'
        };
        const safeResources = (Array.isArray(resources) ? resources : [])
            .filter(resource => resource && labels[resource.type] && sourceHosts[resource.source])
            .map(resource => ({
                ...resource,
                safeSourceUrl: this.getSafeExternalUrl(resource.sourceUrl, sourceHosts[resource.source]),
                safeImageUrl: resource.type === 'media'
                    ? this.getSafeExternalUrl(resource.imageUrl, ['thumb.wikimedia.org', 'upload.wikimedia.org'])
                    : ''
            }))
            .filter(resource => resource.safeSourceUrl && (resource.type !== 'media' || resource.safeImageUrl));
        const cards = safeResources.map(resource => `
            <article class="related-resource-card ${resource.type === 'media' ? 'has-image' : ''}">
                ${resource.safeImageUrl ? `
                    <a class="related-resource-image-link" href="${escape(resource.safeSourceUrl)}" target="_blank" rel="noopener noreferrer">
                        <img class="related-resource-image" src="${escape(resource.safeImageUrl)}"
                             alt="${escape(resource.title)}" loading="lazy" decoding="async">
                    </a>
                ` : ''}
                <div class="related-resource-copy">
                    <span class="related-resource-type">${escape(labels[resource.type])}</span>
                    <h4>${escape(resource.title)}</h4>
                    ${resource.description ? `<p>${escape(resource.description)}</p>` : ''}
                    ${resource.type === 'media' ? `
                        <p class="related-resource-credit">
                            ${resource.artist ? `By ${escape(resource.artist)} · ` : ''}
                            ${resource.licenseUrl
                                ? `<a href="${escape(this.getSafeExternalUrl(resource.licenseUrl, ['creativecommons.org']) || resource.safeSourceUrl)}" target="_blank" rel="noopener noreferrer">${escape(resource.license)}</a>`
                                : escape(resource.license)}
                        </p>
                    ` : ''}
                    <a class="related-resource-source" href="${escape(resource.safeSourceUrl)}" target="_blank" rel="noopener noreferrer">
                        Source: ${escape(resource.source)} <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i>
                    </a>
                </div>
            </article>
        `).join('');
        const status = errors.length
            ? `<p class="related-resource-status" role="status">Some reference sources could not be reached. Definitions and saving still work.</p>`
            : '';
        const empty = safeResources.length
            ? ''
            : `<p class="related-resource-empty">${errors.length ? 'No references were returned this time.' : 'No matching phrase, film or openly licensed image was found.'}</p>`;
        return `
            <section class="related-resources" aria-label="Word references">
                <div class="related-resources-heading">
                    <div>
                        <h3><i class="fas fa-compass" aria-hidden="true"></i> Language &amp; culture connections</h3>
                        <p>Phrase definitions, film references and openly licensed images, with sources.</p>
                    </div>
                </div>
                ${status}
                <div class="related-resources-grid">${cards}</div>
                ${empty}
            </section>
        `;
    }
    
    showAIResult(wordData) {
        const resultDiv = document.getElementById('aiResult');
        const escape = (value) => this.escapeHtml(value);
        const senses = Array.isArray(wordData.senses) ? wordData.senses : [];
        const ai = wordData.ai || null;
        const baseForm = ai?.baseForm || wordData.baseForm;
        const baseDefinition = ai?.baseDefinition || wordData.baseDefinition;
        
        const html = `
            <div class="ai-word-header">
                <div>
                    <div class="ai-word-title">${escape(wordData.word)}</div>
                    <div class="ai-word-meta">
                        <span class="ai-tag pos">${escape(wordData.partOfSpeech)}</span>
                        ${senses.length ? `<span class="ai-tag">${senses.length} ${senses.length === 1 ? 'meaning' : 'meanings'}</span>` : ''}
                        ${wordData.pronunciation ? `<span class="ai-pronunciation">${escape(wordData.pronunciation)}</span>` : ''}
                    </div>
                </div>
                <button class="modal-close" type="button" id="closeAIResult" aria-label="Close lookup result">&times;</button>
            </div>
            
            ${baseForm && baseForm.toLocaleLowerCase() !== wordData.word.toLocaleLowerCase() ? `
            <div class="ai-definition" style="margin-bottom: 12px;">
                <strong>${ai ? 'Base form' : 'Possible base form'}: ${escape(baseForm)}</strong>
                ${baseDefinition ? `<p>${escape(baseDefinition)}</p>` : ''}
            </div>` : ''}

            <h4 class="ai-section-label">${senses.length ? 'Dictionary definitions' : 'AI explanation'}</h4>
            ${senses.length ? `
                <div class="ai-senses-grid">
                    ${senses.map((sense, index) => `
                        <div class="ai-definition">
                            <strong>${escape(sense.partOfSpeech || 'Meaning')} · ${index + 1}</strong>
                            <p>${escape(sense.definition)}</p>
                            ${sense.examples?.length ? `<ul>${sense.examples.slice(0, 3).map(example => `<li>${escape(example)}</li>`).join('')}</ul>` : ''}
                            <small>
                                ${escape((sense.sources || []).join(', ') || 'Dictionary')}
                                ${sense.sourceUrl ? ` · <a href="${escape(sense.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source</a>` : ''}
                            </small>
                        </div>
                    `).join('')}
                </div>
            ` : '<p class="ai-note">No dictionary entry was found; this explanation is AI-generated.</p>'}

            ${ai ? `
            <div class="ai-gemini-box">
                <h4><i class="fas fa-robot" aria-hidden="true"></i> Gemini explanation</h4>
                <p>${escape(ai.explanation)}</p>
                ${ai.examples?.length ? `<ul>${ai.examples.map(example => `<li>${escape(example)}</li>`).join('')}</ul>` : ''}
                <small>AI-generated; verify details against the dictionary sources.</small>
            </div>` : ''}

            ${this.renderLearningAids(ai || wordData.learningAids)}

            ${wordData.aiMessage ? `<p class="ai-note">${escape(wordData.aiMessage)}</p>` : ''}
            ${wordData.aiError ? `<p class="ai-note is-error" role="alert">AI enrichment unavailable: ${escape(wordData.aiError)}</p>` : ''}

            ${this.renderRelatedResources(wordData.relatedResources, wordData.relatedResourceErrors)}
            ${this.renderFilmQuotes(wordData.word)}
            ${this.renderWordExtras(wordData.word)}
            
            <div class="ai-result-footer">
                <button class="btn btn-success" id="saveAIWord" type="button">
                    <i class="fas fa-save" aria-hidden="true"></i> Save to Dictionary
                </button>
                <button class="btn btn-outline" id="editAIWord" type="button">
                    <i class="fas fa-edit" aria-hidden="true"></i> Edit First
                </button>
            </div>
        `;
        
        resultDiv.innerHTML = html;
        document.getElementById('closeAIResult').addEventListener('click', () => {
            resultDiv.classList.remove('active');
        });
        document.getElementById('editAIWord').addEventListener('click', () => {
            this.showAddWordModal(wordData.word, wordData);
        });
        
        document.getElementById('saveAIWord').addEventListener('click', async (event) => {
            const saveButton = event.currentTarget;
            const saveButtonMarkup = saveButton.innerHTML;
            saveButton.disabled = true;
            saveButton.textContent = 'Saving word…';
            const wordToSave = { ...wordData };
            if (ai) {
                wordToSave.definition = wordData.definition || ai.explanation;
                wordToSave.partOfSpeech = wordData.partOfSpeech || ai.partOfSpeech || 'unknown';
                wordToSave.senses = [
                    ...senses,
                    {
                        definition: ai.explanation,
                        partOfSpeech: ai.partOfSpeech || wordData.partOfSpeech,
                        examples: ai.examples || [],
                        synonyms: [],
                        antonyms: [],
                        sources: ['Gemini AI (generated)'],
                        sourceUrl: ''
                    }
                ];
                wordToSave.baseForm = ai.baseForm || wordData.baseForm || '';
                wordToSave.baseDefinition = ai.baseDefinition || wordData.baseDefinition || '';
                const learningAids = this.getLearningAids(ai);
                if (learningAids) wordToSave.learningAids = learningAids;
            }
            let savedWord;
            try {
                savedWord = await this.addWord(wordToSave);
            } finally {
                if (!savedWord) {
                    saveButton.disabled = false;
                    saveButton.innerHTML = saveButtonMarkup;
                }
            }
            if (savedWord) {
                resultDiv.classList.remove('active');
                document.getElementById('aiWordInput').value = '';
            }
        });
    }
    
    // ===== WORD MANAGEMENT =====
    showAddWordModal(word = '', data = null) {
        this.editingWordData = data;
        const modal = document.getElementById('wordModal');
        const modalBody = document.getElementById('wordModalBody');
        const escape = (value) => this.escapeHtml(value);
        const isEditing = data && data.id !== undefined;
        const editableSense = isEditing ? this.getWordSenses(data)[0] : data;
        const standardPartsOfSpeech = ['noun', 'verb', 'adjective', 'adverb'];
        const customPartOfSpeech = editableSense?.partOfSpeech
            && !standardPartsOfSpeech.includes(editableSense.partOfSpeech.toLocaleLowerCase())
            ? `<option value="${escape(editableSense.partOfSpeech)}" selected>${escape(editableSense.partOfSpeech)}</option>`
            : '';
        document.getElementById('wordModalHeadingText').textContent = isEditing ? 'Edit word' : 'Add a word';
        const prevNav = document.getElementById('prevWordModalBtn');
        const nextNav = document.getElementById('nextWordModalBtn');
        if (prevNav) prevNav.hidden = true;
        if (nextNav) nextNav.hidden = true;
        
        modalBody.innerHTML = `
            <form id="wordForm" class="word-form">
                <div class="form-grid">
                    <div class="form-col">
                        <div class="form-field">
                            <label for="formWord"><i class="fas fa-font" aria-hidden="true"></i> Word *</label>
                            <input type="text" class="form-control" id="formWord" value="${escape(word)}" maxlength="200" required>
                        </div>
                        
                        <div class="form-field">
                            <label for="formDefinition"><i class="fas fa-book" aria-hidden="true"></i> Definition *</label>
                            <textarea class="form-control" id="formDefinition" rows="4" maxlength="10000" required>${escape(editableSense?.definition || data?.definition || '')}</textarea>
                        </div>
                        
                        <div class="form-field">
                            <label for="formExamples"><i class="fas fa-comment" aria-hidden="true"></i> Examples (one per line)</label>
                            <textarea class="form-control" id="formExamples" rows="3">${escape((editableSense?.examples || data?.examples || []).join('\n'))}</textarea>
                        </div>
                    </div>
                    
                    <div class="form-col">
                        <div class="form-field">
                            <label for="formPartOfSpeech"><i class="fas fa-tag" aria-hidden="true"></i> Part of Speech</label>
                            <select class="form-control" id="formPartOfSpeech">
                                ${customPartOfSpeech}
                                <option value="noun" ${(editableSense?.partOfSpeech?.toLocaleLowerCase() === 'noun' || !editableSense) ? 'selected' : ''}>Noun</option>
                                <option value="verb" ${editableSense?.partOfSpeech?.toLocaleLowerCase() === 'verb' ? 'selected' : ''}>Verb</option>
                                <option value="adjective" ${editableSense?.partOfSpeech?.toLocaleLowerCase() === 'adjective' ? 'selected' : ''}>Adjective</option>
                                <option value="adverb" ${editableSense?.partOfSpeech?.toLocaleLowerCase() === 'adverb' ? 'selected' : ''}>Adverb</option>
                            </select>
                        </div>
                        
                        <div class="form-field">
                            <label for="formSynonyms"><i class="fas fa-sync-alt" aria-hidden="true"></i> Synonyms (comma separated)</label>
                            <input type="text" class="form-control" id="formSynonyms" value="${escape((editableSense?.synonyms || data?.synonyms || []).join(', '))}">
                        </div>
                        
                        <div class="form-field">
                            <label for="formAntonyms"><i class="fas fa-random" aria-hidden="true"></i> Antonyms (comma separated)</label>
                            <input type="text" class="form-control" id="formAntonyms" value="${escape((editableSense?.antonyms || data?.antonyms || []).join(', '))}">
                        </div>
                        
                        <div class="form-field">
                            <label for="formPronunciation"><i class="fas fa-volume-up" aria-hidden="true"></i> Pronunciation</label>
                            <input type="text" class="form-control" id="formPronunciation" value="${escape(data?.pronunciation || '')}" maxlength="200" placeholder="/ˈsɛr.ən.dɪp.ɪ.ti/">
                        </div>
                    </div>
                </div>
                
                <div class="form-actions">
                    <button type="button" class="btn btn-outline" id="cancelWordForm">Cancel</button>
                    <button type="submit" class="btn btn-primary">
                        <i class="fas fa-save" aria-hidden="true"></i> ${isEditing ? 'Update Word' : 'Save Word'}
                    </button>
                </div>
            </form>
        `;
        
        document.getElementById('cancelWordForm').addEventListener('click', () => {
            modal.classList.remove('active');
        });
        const form = document.getElementById('wordForm');
        form.onsubmit = (e) => {
            e.preventDefault();
            this.saveWordFromForm();
        };
        
        modal.classList.add('active');
        document.getElementById('formWord').focus();
    }
    
    async saveWordFromForm() {
        const editingWord = this.editingWordData && this.editingWordData.id !== undefined
            ? this.editingWordData
            : null;
        const wordText = document.getElementById('formWord').value.trim();
        const definition = document.getElementById('formDefinition').value.trim();
        const examples = document.getElementById('formExamples').value.split('\n')
            .map(example => example.trim())
            .filter(Boolean)
            .slice(0, 20);
        const partOfSpeech = document.getElementById('formPartOfSpeech').value;
        const pronunciation = document.getElementById('formPronunciation').value.trim();
        const synonyms = document.getElementById('formSynonyms').value.split(',').map(s => s.trim()).filter(s => s).slice(0, 20);
        const antonyms = document.getElementById('formAntonyms').value.split(',').map(a => a.trim()).filter(a => a).slice(0, 20);
        if (!wordText || wordText.length > 200
            || !definition || definition.length > 10000
            || partOfSpeech.length > 80
            || pronunciation.length > 200
            || examples.some(example => example.length > 1000)
            || synonyms.some(value => value.length > 100)
            || antonyms.some(value => value.length > 100)) {
            this.showToast('Check the word details; one or more fields are empty or exceed the allowed length.', 'error');
            return null;
        }
        const inheritedSenses = editingWord ? this.getWordSenses(editingWord) : (this.editingWordData?.senses || []);
        const ai = this.editingWordData?.ai;
        const learningAids = this.getLearningAids(
            this.editingWordData?.learningAids || ai
        );
        const editedSenses = editingWord && inheritedSenses.length
            ? [{
                ...inheritedSenses[0],
                definition,
                partOfSpeech,
                examples,
                synonyms,
                antonyms
            }, ...inheritedSenses.slice(1)]
            : null;
        const wordData = {
            word: wordText,
            definition,
            partOfSpeech,
            pronunciation,
            examples,
            synonyms,
            antonyms,
            source: editingWord ? (editingWord.source || 'Dictionary Manager') : 'Manual Entry',
            senses: editedSenses || this.mergeSenseRecords([
                ...inheritedSenses,
                {
                    definition,
                    partOfSpeech,
                    examples,
                    synonyms: [],
                    antonyms: [],
                    sources: ['Manual Entry'],
                    sourceUrl: ''
                },
                ...(ai ? [{
                    definition: ai.explanation,
                    partOfSpeech: ai.partOfSpeech || partOfSpeech,
                    examples: ai.examples || [],
                    synonyms: [],
                    antonyms: [],
                    sources: ['Gemini AI (generated)'],
                    sourceUrl: ''
                }] : [])
            ]),
            baseForm: ai?.baseForm || this.editingWordData?.baseForm || '',
            baseDefinition: ai?.baseDefinition || this.editingWordData?.baseDefinition || '',
            relatedResources: this.editingWordData?.relatedResources,
            learningAids: learningAids || undefined,
            ...(editingWord ? {
                id: editingWord.id,
                mastered: editingWord.mastered === true,
                createdAt: editingWord.createdAt
            } : {})
        };
        
        const submitButton = document.querySelector('#wordForm button[type="submit"]');
        const submitMarkup = submitButton.innerHTML;
        submitButton.disabled = true;
        submitButton.textContent = editingWord ? 'Updating word…' : 'Saving word…';
        let savedWord;
        try {
            savedWord = editingWord
                ? await this.updateWord(editingWord.id, wordData)
                : await this.addWord(wordData);
        } finally {
            if (!savedWord) {
                submitButton.disabled = false;
                submitButton.innerHTML = submitMarkup;
            }
        }
        if (savedWord) {
            document.getElementById('wordModal').classList.remove('active');
            if (editingWord) this.viewWord(savedWord.id);
        }
    }
    
    async addWord(wordData) {
        let wordWithResources = { ...wordData };
        const relatedResourcesPromise = Array.isArray(wordWithResources.relatedResources)
            ? Promise.resolve({
                items: wordWithResources.relatedResources,
                errors: Array.isArray(wordWithResources.relatedResourceErrors)
                    ? wordWithResources.relatedResourceErrors
                    : []
            })
            : (async () => {
            this.showToast('Finding sourced phrases and open-license media…', 'info');
            return this.fetchRelatedResources(wordWithResources.word, wordWithResources.baseForm);
        })();
        const existingLearningAids = this.getLearningAids(
            wordWithResources.learningAids || wordWithResources.ai
        );
        const enrichmentAlreadyAttempted = Boolean(
            wordWithResources.ai || wordWithResources.aiMessage || wordWithResources.aiError
        );
        const learningAidsPromise = existingLearningAids
            ? Promise.resolve({ learningAids: existingLearningAids, message: '' })
            : enrichmentAlreadyAttempted
                ? Promise.resolve({
                    learningAids: null,
                    message: wordWithResources.aiError || wordWithResources.aiMessage
                })
                : this.generateLearningAids(wordWithResources);
        const [lookup, generatedAids] = await Promise.all([
            relatedResourcesPromise,
            learningAidsPromise
        ]);
        wordWithResources.relatedResources = lookup.items;
        const learningAids = existingLearningAids || generatedAids.learningAids;
        if (learningAids) wordWithResources.learningAids = learningAids;
        else delete wordWithResources.learningAids;
        const resourceErrors = lookup.errors;
        const aiLearningAidMessage = generatedAids.message;
        const persistedWordData = { ...wordWithResources };
        delete persistedWordData.relatedResourceErrors;
        delete persistedWordData.ai;
        delete persistedWordData.aiMessage;
        delete persistedWordData.aiError;
        const newWord = {
            id: Date.now() + Math.random(),
            ...persistedWordData,
            mastered: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        
        const saved = await this.saveRemoteOperation(
            { operation: 'upsert', word: newWord },
            `"${newWord.word}" sent to GitHub Actions`
        );
        if (!saved) return null;
        const notices = [];
        if (resourceErrors.length) {
            notices.push('some reference sources were unavailable');
        }
        if (aiLearningAidMessage) notices.push('AI memory aids were not generated');
        if (!newWord.relatedResources.length && !resourceErrors.length) notices.push('no matching references were found');
        const detail = notices.length ? `; ${notices.join('; ')}` : ` with ${newWord.relatedResources.length} sourced references and ${newWord.learningAids ? 'original AI learning aids' : 'no AI learning aids'}`;
        this.showToast(`"${newWord.word}" queued${detail}.`, notices.length ? 'info' : 'success');
        return newWord;
    }

    async updateWord(wordId, wordData) {
        const existing = this.words.find(word => String(word.id) === String(wordId));
        if (!existing) {
            this.showToast('This word is no longer in the dictionary. Sync and try again.', 'error');
            return null;
        }

        const updatedText = wordData.word.trim();
        const duplicate = this.words.find(word =>
            String(word.id) !== String(wordId)
            && word.word.trim().toLocaleLowerCase() === updatedText.toLocaleLowerCase()
        );
        if (duplicate) {
            this.showToast(`"${updatedText}" already exists. Edit that entry instead.`, 'error');
            return null;
        }

        const updatedWord = {
            ...existing,
            ...wordData,
            id: existing.id,
            createdAt: existing.createdAt,
            mastered: existing.mastered === true,
            updatedAt: new Date().toISOString()
        };
        const saved = await this.saveRemoteOperation(
            { operation: 'upsert', word: updatedWord },
            `Changes to "${updatedWord.word}" sent to GitHub Actions`
        );
        return saved ? updatedWord : null;
    }

    async refreshWordReferences(wordId, options = {}) {
        const word = this.words.find(item => String(item.id) === String(wordId));
        if (!word) return { saved: false, errors: 0, reason: 'missing-word' };

        const lookup = await this.fetchRelatedResources(word.word, word.baseForm);
        if (lookup.errors.length === 3) {
            return { saved: false, errors: lookup.errors.length, reason: 'sources-unavailable' };
        }

        const relatedResources = lookup.errors.length
            ? this.mergeRelatedResources(lookup.items, word.relatedResources || [])
            : lookup.items;
        const updatedWord = {
            ...word,
            relatedResources,
            updatedAt: new Date().toISOString()
        };
        const saved = await this.saveRemoteOperation(
            { operation: 'upsert', word: updatedWord },
            `Updated references for "${word.word}" queued for GitHub`,
            {
                quiet: options.quiet === true,
                deferRender: options.deferRender === true
            }
        );
        return { saved, errors: lookup.errors.length, reason: saved ? '' : 'save-failed' };
    }

    async refreshAllReferences() {
        if (this.isRefreshingAllReferences || !this.words.length) return;
        const words = [...this.words];
        if (!confirm(`Refresh references for all ${words.length} words? Each word will be checked against public dictionary and reference sources, and successful updates will be queued to GitHub.`)) {
            return;
        }

        const button = document.getElementById('refreshAllReferencesBtn');
        const originalMarkup = button.innerHTML;
        const originalLabel = button.getAttribute('aria-label');
        this.isRefreshingAllReferences = true;
        button.disabled = true;
        let queued = 0;
        let failed = 0;
        let sourceErrors = 0;
        let firstError = '';

        try {
            for (let index = 0; index < words.length; index++) {
                button.innerHTML = `<i class="fas fa-sync-alt fa-spin" aria-hidden="true"></i> ${index + 1}/${words.length}`;
                button.setAttribute('aria-label', `Refreshing references for ${words[index].word}, ${index + 1} of ${words.length}`);
                try {
                    const result = await this.refreshWordReferences(words[index].id, {
                        quiet: true,
                        deferRender: true
                    });
                    sourceErrors += result.errors;
                    if (result.saved) {
                        queued++;
                    } else {
                        failed++;
                        firstError = firstError || (
                            result.reason === 'sources-unavailable'
                                ? 'All reference sources were unavailable for at least one word.'
                                : this.lastSaveError || 'A word update could not be queued.'
                        );
                    }
                } catch (error) {
                    failed++;
                    firstError = firstError || error.message;
                    console.error(`Reference refresh failed for "${words[index].word}":`, error);
                }
            }
        } finally {
            this.isRefreshingAllReferences = false;
            button.disabled = this.words.length === 0;
            button.innerHTML = originalMarkup;
            if (originalLabel) button.setAttribute('aria-label', originalLabel);
            else button.removeAttribute('aria-label');
            this.words = this.applyPendingOperations(this.words);
            this.updateStats();
            this.renderWordList();
            if (document.getElementById('wordModal').classList.contains('active')
                && this.currentWordId !== undefined) {
                this.viewWord(this.currentWordId);
            }
        }

        const summary = `${queued} of ${words.length} word updates queued${failed ? `; ${failed} failed (${firstError})` : ''}${sourceErrors ? `; ${sourceErrors} source lookups failed` : ''}.`;
        this.showToast(summary, failed || sourceErrors ? 'info' : 'success');
    }

    speakWord(wordId) {
        const word = this.words.find(item => String(item.id) === String(wordId));
        if (word) this.speakText(word.word, `Pronouncing "${word.word}"`);
    }

    speakDetails(wordId) {
        const word = this.words.find(item => String(item.id) === String(wordId));
        if (!word) return;
        const details = this.getWordSenses(word).map((sense, index) => {
            const example = sense.examples[0] ? ` Example: ${sense.examples[0]}` : '';
            return `Meaning ${index + 1}: ${sense.definition}.${example}`;
        }).join(' ');
        this.speakText(`${word.word}. ${details}`, `Reading details for "${word.word}"`);
    }

    speakText(text, description) {
        const speech = window.speechSynthesis;
        const Utterance = window.SpeechSynthesisUtterance;
        if (!speech || typeof Utterance !== 'function') {
            this.showToast('Speech playback is not supported in this browser.', 'error');
            return;
        }
        try {
            speech.cancel();
            const utterance = new Utterance(text);
            utterance.lang = 'en-US';
            utterance.rate = 0.9;
            const englishVoice = typeof speech.getVoices === 'function'
                ? speech.getVoices().find(voice => voice.lang.toLocaleLowerCase().startsWith('en'))
                : null;
            if (englishVoice) utterance.voice = englishVoice;
            utterance.onerror = event => {
                if (event.error !== 'canceled' && event.error !== 'interrupted') {
                    this.showToast(`Could not play speech: ${event.error || 'speech playback failed'}`, 'error');
                }
            };
            speech.speak(utterance);
            this.showToast(description, 'info');
        } catch (error) {
            console.error('Speech playback failed:', error);
            this.showToast(error.message || 'Speech playback failed.', 'error');
        }
    }
    
    async toggleMastered(wordId) {
        const word = this.words.find(w => String(w.id) === String(wordId));
        if (!word) return false;
        const nextState = word.mastered !== true;
        return this.saveRemoteOperation(
            {
                operation: 'mastered',
                wordId: word.id,
                wordText: word.word,
                mastered: nextState,
                updatedAt: new Date().toISOString()
            },
            `"${word.word}" marked as ${nextState ? 'mastered' : 'learning'}`
        );
    }

    async deleteWord(wordId) {
        const word = this.words.find(w => String(w.id) === String(wordId));
        if (!word) return;
        
        if (confirm(`Delete "${word.word}" from your dictionary?`)) {
            const saved = await this.saveRemoteOperation(
                { operation: 'delete', wordId: word.id, wordText: word.word },
                `Delete of "${word.word}" sent to GitHub Actions`
            );
            if (saved) document.getElementById('wordModal').classList.remove('active');
        }
    }
    
    viewWord(wordId) {
        const word = this.words.find(w => String(w.id) === String(wordId));
        if (!word) return;
        const escape = (value) => this.escapeHtml(value);
        const senses = this.getWordSenses(word);
        const isMastered = word.mastered === true;
        this.currentWordId = word.id;
        document.getElementById('wordModalHeadingText').textContent = 'Word Details';
        const modal = document.getElementById('wordModal');
        const modalBody = document.getElementById('wordModalBody');
        
        modalBody.innerHTML = `
            <div class="word-detail-layout">
                <div class="word-detail-top">
                    <div class="word-detail-heading">
                        <h1 class="word-title-large">${escape(word.word)}</h1>
                        ${word.pronunciation ? `<span class="word-detail-pron">${escape(word.pronunciation)}</span>` : ''}
                    </div>
                    <div class="word-meta-pills">
                        <span class="meta-pill"><i class="fas fa-tag" aria-hidden="true"></i> ${escape(word.partOfSpeech || 'word')}</span>
                        <span class="meta-pill"><i class="fas fa-layer-group" aria-hidden="true"></i> ${senses.length} ${senses.length === 1 ? 'meaning' : 'meanings'}</span>
                        <span class="meta-pill"><i class="fas fa-calendar" aria-hidden="true"></i> Added ${escape(new Date(word.createdAt).toLocaleDateString())}</span>
                        <span class="meta-pill ${isMastered ? 'is-mastered' : ''}"><i class="fas ${isMastered ? 'fa-check-circle' : 'fa-seedling'}" aria-hidden="true"></i> ${isMastered ? 'Mastered' : 'Learning'}</span>
                    </div>
                    <div class="word-action-bar">
                        <button class="btn btn-outline btn-sm" id="speakViewedWord" type="button">
                            <i class="fas fa-volume-up" aria-hidden="true"></i> Pronounce
                        </button>
                        <button class="btn btn-outline btn-sm" id="speakViewedDetails" type="button">
                            <i class="fas fa-headphones" aria-hidden="true"></i> Read aloud
                        </button>
                        <button class="btn btn-outline btn-sm ${isMastered ? 'is-active' : ''}" id="toggleMasteredViewedWord" type="button" aria-pressed="${isMastered}">
                            <i class="fas ${isMastered ? 'fa-check-circle' : 'fa-circle-check'}" aria-hidden="true"></i> ${isMastered ? 'Mastered' : 'Mark mastered'}
                        </button>
                        <button class="btn btn-outline btn-sm" id="copyViewedWord" type="button">
                            <i class="fas fa-copy" aria-hidden="true"></i> Copy
                        </button>
                        <button class="btn btn-outline btn-sm" id="editViewedWord" type="button">
                            <i class="fas fa-edit" aria-hidden="true"></i> Edit
                        </button>
                        <button class="btn btn-outline btn-sm" id="refreshViewedReferences" type="button">
                            <i class="fas fa-sync-alt" aria-hidden="true"></i> Refresh refs
                        </button>
                        <button class="btn btn-danger-outline btn-sm" id="deleteViewedWord" type="button">
                            <i class="fas fa-trash" aria-hidden="true"></i> Delete
                        </button>
                    </div>
                </div>

                <div class="detail-tabs" role="tablist" aria-label="Word detail sections">
                    <button class="detail-tab active" role="tab" type="button" aria-selected="true" data-tab="overview">
                        <i class="fas fa-book-open" aria-hidden="true"></i> Overview
                    </button>
                    <button class="detail-tab" role="tab" type="button" aria-selected="false" data-tab="quotes">
                        <i class="fas fa-clapperboard" aria-hidden="true"></i> Film &amp; TV quotes
                    </button>
                    <button class="detail-tab" role="tab" type="button" aria-selected="false" data-tab="deeper">
                        <i class="fas fa-layer-group" aria-hidden="true"></i> Go deeper
                    </button>
                </div>

                <div class="detail-panel" role="tabpanel" data-panel="overview">
                    <div class="definition-box">
                        <h3><i class="fas fa-list-ul" aria-hidden="true"></i> Meanings, examples &amp; relations</h3>
                        <div class="definition-list">
                            ${senses.map((sense, index) => `
                                <div class="definition-content">
                                    <div class="sense-head">
                                        <strong>${escape(sense.partOfSpeech || 'Meaning')} · ${index + 1}</strong>
                                        <span class="sense-source">
                                            ${escape((sense.sources || []).join(', ') || 'Dictionary')}
                                            ${sense.sourceUrl ? `<a href="${escape(sense.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source</a>` : ''}
                                        </span>
                                    </div>
                                    <p>${escape(sense.definition)}</p>
                                    ${sense.examples && sense.examples.length ? `
                                        <div class="sense-detail-group">
                                            <h4>Examples</h4>
                                            <ul>${sense.examples.map(example => `<li>${escape(example)}</li>`).join('')}</ul>
                                        </div>
                                    ` : ''}
                                    ${(sense.synonyms && sense.synonyms.length) || (sense.antonyms && sense.antonyms.length) ? `
                                        <div class="sense-relations">
                                            ${sense.synonyms && sense.synonyms.length ? `
                                                <div><h4>Synonyms</h4><div class="tags-container">
                                                    ${sense.synonyms.map(value => `<button type="button" class="ai-tag ai-tag-btn synonym" data-related-word="${escape(value)}">${escape(value)}</button>`).join('')}
                                                </div></div>
                                            ` : ''}
                                            ${sense.antonyms && sense.antonyms.length ? `
                                                <div><h4>Antonyms</h4><div class="tags-container">
                                                    ${sense.antonyms.map(value => `<button type="button" class="ai-tag ai-tag-btn antonym" data-related-word="${escape(value)}">${escape(value)}</button>`).join('')}
                                                </div></div>
                                            ` : ''}
                                        </div>
                                    ` : ''}
                                </div>
                            `).join('')}
                            ${word.baseForm && word.baseForm.toLocaleLowerCase() !== word.word.toLocaleLowerCase() ? `
                                <div class="ai-definition">
                                    <strong>Possible base form: ${escape(word.baseForm)}</strong>
                                    ${word.baseDefinition ? `<p>${escape(word.baseDefinition)}</p>` : ''}
                                </div>
                            ` : ''}
                        </div>
                    </div>
                    ${this.renderLearningAids(word.learningAids)}
                    ${this.renderRelatedResources(word.relatedResources || [])}
                </div>

                <div class="detail-panel" role="tabpanel" data-panel="quotes" hidden></div>
                <div class="detail-panel" role="tabpanel" data-panel="deeper" hidden></div>
            </div>
        `;

        const tabs = modalBody.querySelectorAll('.detail-tab');
        const panels = modalBody.querySelectorAll('.detail-panel');
        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const target = tab.dataset.tab;
                tabs.forEach(btn => {
                    const active = btn.dataset.tab === target;
                    btn.classList.toggle('active', active);
                    btn.setAttribute('aria-selected', String(active));
                });
                panels.forEach(panel => {
                    const isTarget = panel.dataset.panel === target;
                    panel.hidden = !isTarget;
                    if (isTarget && !panel.dataset.loaded) {
                        if (target === 'quotes') {
                            panel.innerHTML = this.renderFilmQuotes(word.word);
                            panel.dataset.loaded = '1';
                        } else if (target === 'deeper') {
                            panel.innerHTML = this.renderWordExtras(word.word);
                            panel.dataset.loaded = '1';
                        }
                    }
                });
            });
        });
        
        document.getElementById('speakViewedWord').addEventListener('click', () => this.speakWord(word.id));
        document.getElementById('speakViewedDetails').addEventListener('click', () => this.speakDetails(word.id));
        document.getElementById('toggleMasteredViewedWord').addEventListener('click', async event => {
            const button = event.currentTarget;
            button.disabled = true;
            try {
                const saved = await this.toggleMastered(word.id);
                if (saved && modal.classList.contains('active') && String(this.currentWordId) === String(word.id)) {
                    this.viewWord(word.id);
                }
            } finally {
                if (button.isConnected) button.disabled = false;
            }
        });
        document.getElementById('copyViewedWord').addEventListener('click', () => this.copyWordDetails(word));
        document.getElementById('editViewedWord').addEventListener('click', () => this.showAddWordModal(word.word, word));

        // Prev / Next word navigation inside modal header
        const order = this.lastFilteredIds.length ? this.lastFilteredIds : this.words.map(w => w.id);
        const currentIndex = order.findIndex(id => String(id) === String(word.id));
        const prevNav = document.getElementById('prevWordModalBtn');
        const nextNav = document.getElementById('nextWordModalBtn');
        if (prevNav && nextNav) {
            const hasList = order.length > 1 && currentIndex >= 0;
            prevNav.hidden = !hasList;
            nextNav.hidden = !hasList;
            prevNav.disabled = !hasList || currentIndex === 0;
            nextNav.disabled = !hasList || currentIndex >= order.length - 1;
            prevNav.onclick = () => {
                if (currentIndex > 0) this.viewWord(order[currentIndex - 1]);
            };
            nextNav.onclick = () => {
                if (currentIndex < order.length - 1) this.viewWord(order[currentIndex + 1]);
            };
        }

        // Clickable synonym/antonym chips: jump if saved, else look up online
        modalBody.querySelectorAll('[data-related-word]').forEach(chip => {
            chip.addEventListener('click', () => {
                const term = chip.dataset.relatedWord.trim();
                const existing = this.words.find(w => w.word.trim().toLocaleLowerCase() === term.toLocaleLowerCase());
                if (existing) {
                    this.viewWord(existing.id);
                } else {
                    modal.classList.remove('active');
                    const input = document.getElementById('aiWordInput');
                    if (input) input.value = term;
                    this.analyzeWord();
                }
            });
        });
        document.getElementById('refreshViewedReferences').addEventListener('click', async event => {
            const button = event.currentTarget;
            const originalMarkup = button.innerHTML;
            button.disabled = true;
            button.innerHTML = '<i class="fas fa-sync-alt fa-spin" aria-hidden="true"></i> Refreshing…';
            try {
                const result = await this.refreshWordReferences(word.id, { quiet: true });
                if (!result.saved) {
                    this.showToast(
                        result.reason === 'sources-unavailable'
                            ? 'All reference sources were unavailable; the saved references were left unchanged.'
                            : this.lastSaveError || 'References could not be refreshed.',
                        'error'
                    );
                    return;
                }
                this.showToast(
                    `Reference refresh for "${word.word}" was queued for GitHub${result.errors ? `; ${result.errors} sources were unavailable` : ''}.`,
                    result.errors ? 'info' : 'success'
                );
                this.viewWord(word.id);
            } catch (error) {
                console.error('Reference refresh failed:', error);
                this.showToast(error.message || 'References could not be refreshed.', 'error');
            } finally {
                if (button.isConnected) {
                    button.disabled = false;
                    button.innerHTML = originalMarkup;
                }
            }
        });
        document.getElementById('deleteViewedWord').addEventListener('click', () => this.deleteWord(word.id));
        modal.classList.add('active');
    }
    
    // ===== UI RENDERING =====
    renderWordList(search = '') {
        const grid = document.getElementById('wordsGrid');
        const emptyState = document.getElementById('emptyState');

        const searchLower = (search || document.getElementById('searchInput').value).trim().toLocaleLowerCase();
        const filteredWords = this.words.filter(word => {
            const senses = this.getWordSenses(word);
            const searchableText = [
                word.word,
                word.definition,
                word.partOfSpeech,
                word.baseForm,
                word.baseDefinition,
                ...(word.relatedResources || []).flatMap(resource => [resource.title, resource.description]),
                word.learningAids?.memoryHook,
                word.learningAids?.adLine,
                ...senses.flatMap(sense => [
                    sense.definition,
                    ...(sense.examples || []),
                    ...(sense.synonyms || []),
                    ...(sense.antonyms || [])
                ])
            ].join(' ').toLocaleLowerCase();
            const matchesSearch = !searchLower || searchableText.includes(searchLower);
            const matchesPartOfSpeech = this.currentPartOfSpeech === 'all' ||
                senses.some(sense => (sense.partOfSpeech || word.partOfSpeech).toLocaleLowerCase() === this.currentPartOfSpeech);
            const matchesStatus = this.currentStatus === 'all'
                || (this.currentStatus === 'mastered' && word.mastered === true)
                || (this.currentStatus === 'learning' && word.mastered !== true);
            const firstLetter = word.word.trim().charAt(0).toUpperCase();
            const matchesLetter = this.currentLetter === 'all' || firstLetter === this.currentLetter;
            return matchesSearch && matchesPartOfSpeech && matchesStatus && matchesLetter;
        });

        if (this.currentSort === 'newest') {
            filteredWords.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        } else if (this.currentSort === 'meanings') {
            filteredWords.sort((a, b) => this.getWordSenses(b).length - this.getWordSenses(a).length ||
                a.word.localeCompare(b.word));
        } else {
            filteredWords.sort((a, b) => a.word.localeCompare(b.word));
        }

        const visibleWords = filteredWords.slice(0, this.visibleWordCount);
        this.lastFilteredIds = filteredWords.map(w => w.id);
        document.getElementById('resultCount').textContent =
            `${filteredWords.length} ${filteredWords.length === 1 ? 'word' : 'words'}`;
        const loadMoreWrap = document.getElementById('loadMoreWrap');
        loadMoreWrap.classList.toggle('active', visibleWords.length < filteredWords.length);
        document.getElementById('loadMoreBtn').textContent =
            `Show ${Math.min(this.pageSize, filteredWords.length - visibleWords.length)} more words`;

        if (filteredWords.length === 0) {
            grid.innerHTML = '';
            emptyState.classList.add('active');
            const noWords = this.words.length === 0;
            document.getElementById('emptyStateTitle').textContent =
                noWords ? 'Your word shelf is waiting' : 'No matching words';
            document.getElementById('emptyStateMessage').textContent =
                noWords
                    ? 'Look up a word or add one manually to start building your shared vocabulary.'
                    : 'Try a different search or clear the selected filters.';
            document.getElementById('startAI').hidden = !noWords;
            document.getElementById('addFirstWord').hidden = !noWords;
            document.getElementById('clearFiltersBtn').hidden = noWords;
            return;
        }
        
        emptyState.classList.remove('active');
        
        grid.innerHTML = visibleWords.map(word => {
            const senses = this.getWordSenses(word);
            const relations = senses.flatMap((sense, index) => [
                ...(sense.synonyms || []).slice(0, 2).map(value => ({ value, type: 'synonym', index })),
                ...(sense.antonyms || []).slice(0, 1).map(value => ({ value, type: 'antonym', index }))
            ]).slice(0, 4);
            const example = senses.flatMap(sense => sense.examples || []).find(Boolean);
            const isMastered = word.mastered === true;
            const posKey = String(senses[0]?.partOfSpeech || word.partOfSpeech || 'word').trim().toLocaleLowerCase();
            return `
            <div class="word-card ${isMastered ? 'is-mastered' : ''}" data-word-id="${this.escapeHtml(word.id)}" data-pos="${this.escapeHtml(posKey)}">
                <div class="word-header">
                    <div class="word-header-copy">
                        <h3 class="word-title">${this.escapeHtml(word.word)}</h3>
                        ${word.pronunciation ? `<span class="word-pronunciation">${this.escapeHtml(word.pronunciation)}</span>` : ''}
                    </div>
                    <div class="word-badges">
                        <span class="ai-tag pos">${this.escapeHtml(senses[0]?.partOfSpeech || word.partOfSpeech || 'word')}</span>
                        ${senses.length > 1 ? `<span class="meaning-count">${senses.length} meanings</span>` : ''}
                        ${isMastered ? `<span class="mastered-badge"><i class="fas fa-check" aria-hidden="true"></i></span>` : ''}
                    </div>
                </div>
                <p class="word-definition">${this.escapeHtml(word.definition)}</p>
                ${relations.length ? `
                    <div class="card-relations">
                        ${relations.map(relation => `<span class="relation-chip ${relation.type}" title="Meaning ${relation.index + 1}">${this.escapeHtml(relation.value)}</span>`).join('')}
                    </div>
                ` : ''}
                ${example ? `<p class="word-example-preview">&ldquo;${this.escapeHtml(example)}&rdquo;</p>` : ''}
                <div class="word-footer">
                    <span class="word-date">${this.escapeHtml(new Date(word.createdAt).toLocaleDateString())}</span>
                    <div class="word-quick-actions">
                        <button type="button" class="btn-icon card-speak-btn" data-word-id="${this.escapeHtml(word.id)}" title="Pronounce ${this.escapeHtml(word.word)}" aria-label="Pronounce ${this.escapeHtml(word.word)}">
                            <i class="fas fa-volume-up" aria-hidden="true"></i>
                        </button>
                        <button type="button" class="btn-icon card-master-btn${isMastered ? ' is-active' : ''}" data-word-id="${this.escapeHtml(word.id)}" title="${isMastered ? 'Mark as learning' : 'Mark as mastered'}" aria-label="${isMastered ? 'Mark as learning' : 'Mark as mastered'}" aria-pressed="${isMastered}">
                            <i class="fas ${isMastered ? 'fa-check' : 'fa-circle-check'}" aria-hidden="true"></i>
                        </button>
                        <span class="word-open-hint">Open <i class="fas fa-arrow-right" aria-hidden="true"></i></span>
                    </div>
                </div>
            </div>
        `}).join('');
        grid.querySelectorAll('.card-speak-btn').forEach(btn => {
            btn.addEventListener('click', event => {
                event.stopPropagation();
                this.speakWord(btn.dataset.wordId);
            });
        });
        grid.querySelectorAll('.card-master-btn').forEach(btn => {
            btn.addEventListener('click', async event => {
                event.stopPropagation();
                btn.disabled = true;
                try {
                    await this.toggleMastered(btn.dataset.wordId);
                } finally {
                    if (btn.isConnected) btn.disabled = false;
                }
            });
        });
        grid.querySelectorAll('.word-card').forEach(card => {
            const word = this.words.find(item => String(item.id) === card.dataset.wordId);
            if (!word) return;

            card.setAttribute('role', 'button');
            card.setAttribute('tabindex', '0');
            card.setAttribute('aria-label', `View ${word.word}`);
            card.addEventListener('click', () => this.viewWord(word.id));
            card.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    this.viewWord(word.id);
                }
            });
        });
    }
    
    updateStats() {
        document.getElementById('totalWords').textContent = this.words.length;
        document.getElementById('totalMeanings').textContent =
            this.words.reduce((total, word) => total + this.getWordSenses(word).length, 0);
        const relations = new Set();
        this.words.forEach(word => this.getWordSenses(word).forEach(sense => {
            (sense.synonyms || []).forEach(value => relations.add(`synonym:${value.toLocaleLowerCase()}`));
            (sense.antonyms || []).forEach(value => relations.add(`antonym:${value.toLocaleLowerCase()}`));
        }));
        document.getElementById('totalRelations').textContent = relations.size;
        const masteredCountEl = document.getElementById('totalMastered');
        const masteredCount = this.words.filter(word => word.mastered === true).length;
        if (masteredCountEl) {
            masteredCountEl.textContent = masteredCount;
        }
        const pct = this.words.length ? Math.round((masteredCount / this.words.length) * 100) : 0;
        const pctEl = document.getElementById('masteryPct');
        const fillEl = document.getElementById('masteryFill');
        if (pctEl) pctEl.textContent = `${pct}%`;
        if (fillEl) fillEl.style.width = `${pct}%`;
        this.renderAlphaRibbon();
        this.renderSpotlight(false);

        const select = document.getElementById('partOfSpeechFilter');
        document.getElementById('refreshAllReferencesBtn').disabled =
            this.words.length === 0 || this.isRefreshingAllReferences;
        const selected = this.currentPartOfSpeech;
        const parts = [...new Set(this.words.flatMap(word =>
            this.getWordSenses(word).map(sense => (sense.partOfSpeech || word.partOfSpeech || '').trim())
        ).filter(Boolean))].sort((a, b) => a.localeCompare(b));
        select.innerHTML = '<option value="all">All word types</option>' +
            parts.map(part => `<option value="${this.escapeHtml(part.toLocaleLowerCase())}">${this.escapeHtml(part)}</option>`).join('');
        if ([...select.options].some(option => option.value === selected)) {
            select.value = selected;
        } else {
            this.currentPartOfSpeech = 'all';
            select.value = 'all';
        }
    }
    
    exportDictionary() {
        const data = {
            words: this.words,
            metadata: {
                exportedAt: new Date().toISOString(),
                totalWords: this.words.length,
                version: '1.0'
            }
        };
        
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `dictionary_export_${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        this.showToast('Dictionary exported successfully!', 'success');
    }
    
    // ===== COPY WORD CARD =====
    async copyWordDetails(word) {
        const senses = this.getWordSenses(word);
        const lines = [
            `${word.word}${word.pronunciation ? ` (${word.pronunciation})` : ''} — ${word.partOfSpeech || ''}`.trim()
        ];
        senses.slice(0, 3).forEach((sense, idx) => {
            lines.push(`${idx + 1}. [${sense.partOfSpeech || 'meaning'}] ${sense.definition}`);
            if (sense.examples?.[0]) lines.push(`   "${sense.examples[0]}"`);
        });
        const text = lines.join('\n');
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            this.showToast(`Copied "${word.word}" to clipboard`, 'success');
        } catch {
            this.showToast('Could not copy to clipboard', 'error');
        }
    }

    // ===== A–Z ALPHABET RIBBON =====
    renderAlphaRibbon() {
        const ribbon = document.getElementById('alphaRibbon');
        if (!ribbon) return;
        const counts = new Map();
        for (const word of this.words) {
            const letter = word.word.trim().charAt(0).toUpperCase();
            if (/^[A-Z]$/.test(letter)) {
                counts.set(letter, (counts.get(letter) || 0) + 1);
            }
        }
        if (this.currentLetter !== 'all' && !counts.has(this.currentLetter)) {
            this.currentLetter = 'all';
        }
        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
        ribbon.innerHTML = [
            `<button type="button" class="alpha-btn alpha-all${this.currentLetter === 'all' ? ' active' : ''}" data-letter="all">All</button>`,
            ...letters.map(letter => {
                const count = counts.get(letter) || 0;
                return `<button type="button" class="alpha-btn${this.currentLetter === letter ? ' active' : ''}" data-letter="${letter}" ${count === 0 ? 'disabled' : ''} title="${count} ${count === 1 ? 'word' : 'words'}">${letter}</button>`;
            })
        ].join('');
        ribbon.querySelectorAll('[data-letter]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.currentLetter = btn.dataset.letter;
                this.visibleWordCount = this.pageSize;
                this.renderAlphaRibbon();
                this.renderWordList();
            });
        });
    }

    // ===== WORD SPOTLIGHT =====
    renderSpotlight(forceShuffle = false) {
        const body = document.getElementById('spotlightBody');
        const footer = document.getElementById('spotlightFooter');
        if (!body || !footer) return;
        if (!this.words.length) {
            body.innerHTML = '<p class="spotlight-def">Add your first word to unlock your daily Word Spotlight.</p>';
            footer.innerHTML = '<span class="word-date">From your collection</span>';
            return;
        }

        let current = !forceShuffle && this.spotlightWordId !== undefined
            ? this.words.find(w => String(w.id) === String(this.spotlightWordId))
            : null;
        if (!current) {
            if (forceShuffle && this.words.length > 1) {
                const pool = this.words.filter(w => String(w.id) !== String(this.spotlightWordId));
                current = pool[Math.floor(Math.random() * pool.length)];
            } else {
                const dayIndex = Math.floor(Date.now() / (24 * 60 * 60 * 1000)) % this.words.length;
                const withExamples = this.words.filter(w => this.getWordSenses(w).some(s => s.examples.length));
                const list = withExamples.length ? withExamples : this.words;
                current = list[dayIndex % list.length];
            }
            this.spotlightWordId = current.id;
        }

        const senses = this.getWordSenses(current);
        const example = senses.flatMap(s => s.examples || []).find(Boolean);
        const escape = value => this.escapeHtml(value);

        body.innerHTML = `
            <div class="spotlight-title-row">
                <h3 class="spotlight-word">${escape(current.word)}</h3>
                <span class="ai-tag pos">${escape(senses[0]?.partOfSpeech || current.partOfSpeech || 'word')}</span>
            </div>
            ${current.pronunciation ? `<span class="spotlight-pron">${escape(current.pronunciation)}</span>` : ''}
            <p class="spotlight-def">${escape(current.definition)}</p>
            ${example ? `<p class="spotlight-example">&ldquo;${escape(example)}&rdquo;</p>` : ''}
        `;

        footer.innerHTML = `
            <button type="button" class="btn-icon" id="spotlightSpeakBtn" title="Pronounce ${escape(current.word)}" aria-label="Pronounce ${escape(current.word)}">
                <i class="fas fa-volume-up" aria-hidden="true"></i>
            </button>
            <button type="button" class="btn btn-outline btn-sm" id="spotlightOpenBtn">
                Open word <i class="fas fa-arrow-right" aria-hidden="true"></i>
            </button>
        `;
        document.getElementById('spotlightSpeakBtn')?.addEventListener('click', () => this.speakWord(current.id));
        document.getElementById('spotlightOpenBtn')?.addEventListener('click', () => this.viewWord(current.id));
    }

    // ===== THEME =====
    setupTheme() {
        if (window.WordStudio) {
            const state = window.WordStudio.getState();
            this.applyTheme(state.mode === 'dark');
            return;
        }
        let saved = null;
        try {
            saved = localStorage.getItem('word-shelf-theme');
        } catch {
            saved = null;
        }
        const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        const useDark = saved === 'dark' || (!saved && prefersDark);
        this.applyTheme(useDark);
    }

    applyTheme(isDark) {
        document.body.classList.toggle('dark-theme', isDark);
        document.documentElement.dataset.mode = isDark ? 'dark' : 'light';
        const button = document.getElementById('themeToggle');
        if (button) {
            button.setAttribute('aria-pressed', String(isDark));
            const icon = button.querySelector('i');
            if (icon) icon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
            const label = button.querySelector('span');
            if (label) label.textContent = isDark ? 'Light' : 'Dark';
        }
        const metaTheme = document.getElementById('metaThemeColor');
        if (metaTheme && !window.WordStudio) {
            metaTheme.setAttribute('content', isDark ? '#0e1815' : '#f5f3ec');
        }
    }
    
    toggleTheme() {
        if (window.WordStudio) {
            window.WordStudio.toggleMode();
            const isDark = window.WordStudio.getState().mode === 'dark';
            this.showToast(`Switched to ${isDark ? 'dark' : 'light'} mode`, 'info');
            return;
        }
        const isDark = !document.body.classList.contains('dark-theme');
        this.applyTheme(isDark);
        try {
            localStorage.setItem('word-shelf-theme', isDark ? 'dark' : 'light');
        } catch {
            // ignore storage failures
        }
        this.showToast(`Switched to ${isDark ? 'dark' : 'light'} mode`, 'info');
    }
    
    // ===== GITHUB SYNC CALLBACKS =====
    onDataUpdate(newData) {
        if (newData && newData.words) {
            console.log('🔄 Received updated data from GitHub');
            
            // Merge with local data
            this.mergeWithGitHubData(newData.words);
            
            // Update UI
            this.updateStats();
            this.renderWordList();
            
            this.showToast('🔄 Synced latest changes from other devices', 'success');
        }
    }
    
    // ===== UTILITIES =====
    escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, (character) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[character]);
    }

    showToast(message, type = 'info') {
        const container = document.getElementById('toastContainer') || this.createToastContainer();
        const safeType = ['success', 'error', 'info'].includes(type) ? type : 'info';
        const icon = safeType === 'success' ? 'check-circle' : safeType === 'error' ? 'exclamation-circle' : 'info-circle';
        
        const toast = document.createElement('div');
        toast.className = `toast ${safeType}`;
        toast.innerHTML = `
            <i class="fas fa-${icon}"></i>
            <div></div>
        `;
        toast.lastElementChild.textContent = message;
        
        container.appendChild(toast);
        
        setTimeout(() => {
            toast.style.animation = 'slideIn 0.3s ease reverse';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }
    
    createToastContainer() {
        const container = document.createElement('div');
        container.id = 'toastContainer';
        container.className = 'toast-container';
        document.body.appendChild(container);
        return container;
    }
}

// ===== INITIALIZE =====
window.dictionary = new DictionaryManager();