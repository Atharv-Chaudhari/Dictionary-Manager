// ===== DICTIONARY MANAGER =====
class DictionaryManager {
    constructor() {
        this.words = [];
        this.currentFilter = 'all';
        this.autoSync = true;
        this.syncInterval = null;
        this.isSyncing = false;
        this.authMode = 'checking';
        this.isGitHubAuthenticated = false;
        this.isGitHubSyncConfigured = false;
        this.lastSyncTime = null;
        
        // GitHub Configuration
        this.githubConfig = {
            owner: 'Atharv-Chaudhari',
            repo: 'Dictionary-Manager',
            branch: 'main',
            rawUrl: 'https://raw.githubusercontent.com',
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
        
        await this.checkGitHubSession();

        // Start auto-sync
        this.startAutoSync();
        await this.syncFromGitHub();

        if (new URLSearchParams(window.location.search).get('github') === 'connected') {
            this.showToast('GitHub connected. Remote saves are enabled.', 'success');
            window.history.replaceState({}, document.title, window.location.pathname);
        }
    }
    
    // ===== EVENT LISTENERS =====
    setupEventListeners() {
        // Theme toggle
        document.getElementById('themeToggle').addEventListener('click', () => this.toggleTheme());
        document.getElementById('githubConnectBtn').addEventListener('click', () => this.manualSync());
        document.getElementById('githubLogoutBtn').addEventListener('click', () => this.logoutFromGitHub());
        
        // AI Analysis
        document.getElementById('aiAnalyzeBtn').addEventListener('click', () => this.analyzeWord());
        document.getElementById('aiWordInput').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.analyzeWord();
        });
        
        // Manual add buttons
        document.getElementById('manualAddBtn').addEventListener('click', () => this.showAddWordModal());
        document.getElementById('addFirstWord').addEventListener('click', () => this.showAddWordModal());
        document.getElementById('startAI').addEventListener('click', () => {
            document.getElementById('aiWordInput').focus();
        });
        
        // Export
        document.getElementById('exportBtn').addEventListener('click', () => this.exportDictionary());
        
        // Search
        document.getElementById('searchInput').addEventListener('input', (e) => {
            this.renderWordList(e.target.value);
        });
        
        // Filters
        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const filter = e.currentTarget.dataset.filter;
                this.setFilter(filter);
            });
        });
        
        // Modal close
        document.querySelectorAll('.modal-close').forEach(btn => {
            btn.addEventListener('click', function() {
                this.closest('.modal').classList.remove('active');
            });
        });
        
        // Close modal on backdrop click
        document.getElementById('wordModal').addEventListener('click', (e) => {
            if (e.target.id === 'wordModal') {
                e.target.classList.remove('active');
            }
        });
    }
    
    // ===== GITHUB SYNC =====
    async checkGitHubSession() {
        const connectButton = document.getElementById('githubConnectBtn');
        const logoutButton = document.getElementById('githubLogoutBtn');
        try {
            const response = await fetch('/api/auth-session', { cache: 'no-store' });
            if (response.status === 404) {
                this.authMode = 'legacy';
                this.isGitHubAuthenticated = true;
                this.isGitHubSyncConfigured = true;
                connectButton.hidden = true;
                logoutButton.hidden = true;
                this.updateSyncStatus('synced');
                return;
            }
            if (!response.ok) throw new Error(`Session check failed (${response.status})`);
            const session = await response.json();
            this.authMode = 'oauth';
            this.isGitHubAuthenticated = session.authenticated === true;
            this.isGitHubSyncConfigured = session.configured === true;
        } catch (error) {
            console.error('Could not check GitHub sign-in:', error);
            this.authMode = 'oauth';
            this.isGitHubAuthenticated = false;
            this.isGitHubSyncConfigured = false;
        }

        connectButton.hidden = false;
        connectButton.disabled = !this.isGitHubSyncConfigured;
        connectButton.innerHTML = !this.isGitHubSyncConfigured
            ? '<i class="fas fa-exclamation-triangle"></i> Sync Setup Needed'
            : this.isGitHubAuthenticated
                ? '<i class="fas fa-sync-alt"></i> Sync Now'
                : '<i class="fab fa-github"></i> Connect GitHub';
        logoutButton.hidden = !this.isGitHubAuthenticated;
        this.updateSyncStatus(!this.isGitHubSyncConfigured
            ? 'setup'
            : this.isGitHubAuthenticated ? 'synced' : 'disconnected');
    }

    async syncFromGitHub() {
        if (this.isSyncing) return;
        
        this.isSyncing = true;
        await this.checkGitHubSession();
        this.updateSyncStatus('syncing');
        
        try {
            console.log('🔄 Syncing from GitHub...');
            
            const url = `${this.githubConfig.rawUrl}/${this.githubConfig.owner}/${this.githubConfig.repo}/${this.githubConfig.branch}/dictionary.json`;
            const response = await fetch(url, {
                cache: 'no-cache',
                headers: {
                    'Accept': 'application/json'
                }
            });
            
            if (!response.ok) throw new Error(`Dictionary load failed (${response.status})`);

            const data = await response.json();
            if (!Array.isArray(data.words)) throw new Error('Remote dictionary has an invalid format');

            this.words = data.words;
            this.updateStats();
            this.renderWordList();
            this.updateSyncStatus('synced');
            console.log(`✅ Loaded ${data.words.length} remote words`);
            
        } catch (error) {
            console.error('❌ Failed to sync from GitHub:', error);
            this.updateSyncStatus('error');
        } finally {
            this.isSyncing = false;
            this.lastSyncTime = new Date();
        }
    }
    
    mergeWithGitHubData(githubWords) {
        this.words = githubWords;
        this.updateStats();
        this.renderWordList();
    }
    
    async pushToGitHub(operation) {
        if (!this.githubConfig.apiUrl) throw new Error('Remote save endpoint is not configured');

        const response = await fetch(`${this.githubConfig.apiUrl.replace(/\/$/, '')}/sync`, {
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

    async saveRemoteOperation(operation, nextWords, successMessage) {
        if (this.isSyncing) return false;
        if (this.authMode === 'oauth' && !this.isGitHubAuthenticated) {
            const message = this.isGitHubSyncConfigured
                ? 'Connect GitHub before saving changes.'
                : 'GitHub sync is not configured on this Vercel deployment.';
            this.updateSyncStatus(this.isGitHubSyncConfigured ? 'disconnected' : 'setup');
            this.showToast(message, 'error');
            return false;
        }

        this.isSyncing = true;
        this.updateSyncStatus('syncing');
        try {
            await this.pushToGitHub(operation);
            this.words = nextWords;
            this.updateStats();
            this.renderWordList();
            this.updateSyncStatus('queued');
            this.showToast(successMessage, 'success');
            return true;
        } catch (error) {
            console.error('Remote save failed:', error);
            this.updateSyncStatus('error');
            this.showToast(error.message, 'error');
            return false;
        } finally {
            this.isSyncing = false;
        }
    }
    
    // ===== AUTO-SYNC SYSTEM =====
    startAutoSync() {
        // Pull changes from GitHub every 60 seconds
        this.syncInterval = setInterval(() => {
            this.syncFromGitHub();
        }, 60 * 1000);
        
        console.log('🔁 Auto-pull started');
    }
    
    // ===== SYNC INDICATOR =====
    updateSyncStatus(status) {
        const indicator = document.getElementById('syncStatus');
        if (!indicator) return;
        
        const statusConfig = {
            syncing: { icon: 'fa-sync-alt fa-spin', text: 'Syncing...', color: 'var(--warning)' },
            synced: { icon: 'fa-circle', text: 'Remote dictionary', color: 'var(--success)' },
            queued: { icon: 'fa-clock', text: 'Commit queued', color: 'var(--warning)' },
            disconnected: { icon: 'fa-circle', text: 'Connect GitHub to save', color: 'var(--warning)' },
            setup: { icon: 'fa-exclamation-triangle', text: 'Vercel sync setup required', color: 'var(--danger)' },
            error: { icon: 'fa-exclamation-circle', text: 'Sync Error', color: 'var(--danger)' }
        };
        
        const config = statusConfig[status] || statusConfig.synced;
        indicator.innerHTML = `<i class="fas ${config.icon}"></i> ${config.text}`;
        indicator.style.color = config.color;
    }

    async manualSync() {
        await this.checkGitHubSession();
        if (this.authMode === 'oauth' && !this.isGitHubAuthenticated) {
            if (this.isGitHubSyncConfigured) window.location.assign('/api/auth-login');
            return;
        }
        await this.syncFromGitHub();
    }

    async logoutFromGitHub() {
        try {
            const response = await fetch('/api/auth-logout', { method: 'POST' });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Could not sign out');
            await this.checkGitHubSession();
        } catch (error) {
            console.error('GitHub sign-out failed:', error);
            this.showToast(error.message, 'error');
        }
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
        
        try {
            const wordData = await this.analyzeWithDictionaryAPI(word);
            
            if (wordData) {
                this.showAIResult(wordData);
            } else {
                throw new Error('Could not analyze word');
            }
            
        } catch (error) {
            console.error('Analysis failed:', error);
            resultDiv.replaceChildren();
            const message = document.createElement('p');
            message.textContent = `No definition found for "${word}" in the available dictionaries.`;
            resultDiv.appendChild(message);

            const addButton = document.createElement('button');
            addButton.className = 'btn btn-primary';
            addButton.style.marginTop = '15px';
            addButton.innerHTML = '<i class="fas fa-plus"></i> Add Manually';
            addButton.addEventListener('click', () => this.showAddWordModal(word));
            resultDiv.appendChild(addButton);
        }
    }
    
    async analyzeWithDictionaryAPI(word) {
        try {
            const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
            
            if (response.ok) {
                const data = await response.json();
                const firstResult = data[0];
                
                return {
                    word: word,
                    definition: firstResult.meanings[0]?.definitions[0]?.definition || 'No definition available',
                    partOfSpeech: firstResult.meanings[0]?.partOfSpeech || 'unknown',
                    pronunciation: firstResult.phonetic || '/.../',
                    examples: firstResult.meanings[0]?.definitions?.slice(0, 3).map(d => d.example).filter(Boolean) || [],
                    synonyms: firstResult.meanings[0]?.definitions[0]?.synonyms?.slice(0, 3) || [],
                    antonyms: [],
                    difficulty: 'medium',
                    source: 'Dictionary API'
                };
            }
            
        } catch (error) {
            console.log('Dictionary API failed:', error);
        }

        try {
            const response = await fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`);
            if (!response.ok) return null;

            const data = await response.json();
            const entry = Object.entries(data).find(([, definitions]) => Array.isArray(definitions) && definitions.length);
            if (!entry) return null;

            const [partOfSpeech, definitions] = entry;
            const definition = definitions[0];
            return {
                word,
                definition: definition.definition || 'No definition available',
                partOfSpeech,
                pronunciation: definition.sound?.[0]?.ipa || '',
                examples: definition.examples?.slice(0, 3).map(example => typeof example === 'string' ? example : example.text).filter(Boolean) || [],
                synonyms: [],
                antonyms: [],
                difficulty: 'medium',
                source: 'Wiktionary'
            };
        } catch (error) {
            console.log('Wiktionary lookup failed:', error);
            return null;
        }
    }
    
    showAIResult(wordData) {
        const resultDiv = document.getElementById('aiResult');
        
        const html = `
            <div class="ai-word-header">
                <div>
                    <div class="ai-word-title">${wordData.word}</div>
                    <div class="ai-word-meta">
                        <span class="ai-tag">${wordData.partOfSpeech}</span>
                        <span class="ai-tag ${wordData.difficulty}">${wordData.difficulty}</span>
                    </div>
                </div>
                <button class="btn btn-sm" onclick="document.getElementById('aiResult').classList.remove('active')">
                    <i class="fas fa-times"></i>
                </button>
            </div>
            
            <div class="ai-definition">${wordData.definition}</div>
            
            ${wordData.pronunciation ? `<p><strong>Pronunciation:</strong> ${wordData.pronunciation}</p>` : ''}
            
            ${wordData.examples.length > 0 ? `
            <div class="ai-examples">
                <h4><i class="fas fa-comment"></i> Examples</h4>
                <ul>
                    ${wordData.examples.map(ex => `<li>${ex}</li>`).join('')}
                </ul>
            </div>` : ''}
            
            ${wordData.synonyms.length > 0 || wordData.antonyms.length > 0 ? `
            <div class="ai-tags">
                ${wordData.synonyms.map(syn => `<span class="ai-tag synonym">${syn}</span>`).join('')}
                ${wordData.antonyms.map(ant => `<span class="ai-tag antonym">${ant}</span>`).join('')}
            </div>` : ''}
            
            <div style="display: flex; gap: 12px; margin-top: 24px;">
                <button class="btn btn-success" id="saveAIWord">
                    <i class="fas fa-save"></i> Save to Dictionary
                </button>
                <button class="btn btn-outline" onclick="dictionary.showAddWordModal('${wordData.word}', ${JSON.stringify(wordData).replace(/'/g, "\\'")})">
                    <i class="fas fa-edit"></i> Edit First
                </button>
            </div>
        `;
        
        resultDiv.innerHTML = html;
        
        document.getElementById('saveAIWord').addEventListener('click', () => {
            this.addWord(wordData);
            resultDiv.classList.remove('active');
            document.getElementById('aiWordInput').value = '';
        });
    }
    
    // ===== WORD MANAGEMENT =====
    showAddWordModal(word = '', data = null) {
        const modal = document.getElementById('wordModal');
        const modalBody = document.getElementById('wordModalBody');
        
        modalBody.innerHTML = `
            <form id="wordForm" style="display: grid; gap: 24px;">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px;">
                    <div>
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-font"></i> Word *
                            </label>
                            <input type="text" id="formWord" value="${word}" required 
                                   style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-book"></i> Definition *
                            </label>
                            <textarea id="formDefinition" rows="4" required 
                                      style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">${data?.definition || ''}</textarea>
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-comment"></i> Examples (one per line)
                            </label>
                            <textarea id="formExamples" rows="3"
                                      style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">${data?.examples?.join('\n') || ''}</textarea>
                        </div>
                    </div>
                    
                    <div>
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-layer-group"></i> Part of Speech
                            </label>
                            <select id="formPartOfSpeech" 
                                    style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                                <option value="noun" ${(data?.partOfSpeech === 'noun' || !data) ? 'selected' : ''}>Noun</option>
                                <option value="verb" ${data?.partOfSpeech === 'verb' ? 'selected' : ''}>Verb</option>
                                <option value="adjective" ${data?.partOfSpeech === 'adjective' ? 'selected' : ''}>Adjective</option>
                                <option value="adverb" ${data?.partOfSpeech === 'adverb' ? 'selected' : ''}>Adverb</option>
                            </select>
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-bolt"></i> Difficulty
                            </label>
                            <select id="formDifficulty" 
                                    style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                                <option value="easy" ${data?.difficulty === 'easy' ? 'selected' : ''}>Easy</option>
                                <option value="medium" ${(data?.difficulty === 'medium' || !data) ? 'selected' : ''}>Medium</option>
                                <option value="hard" ${data?.difficulty === 'hard' ? 'selected' : ''}>Hard</option>
                            </select>
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-sync-alt"></i> Synonyms (comma separated)
                            </label>
                            <input type="text" id="formSynonyms" value="${data?.synonyms?.join(', ') || ''}"
                                   style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-random"></i> Antonyms (comma separated)
                            </label>
                            <input type="text" id="formAntonyms" value="${data?.antonyms?.join(', ') || ''}"
                                   style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-volume-up"></i> Pronunciation
                            </label>
                            <input type="text" id="formPronunciation" value="${data?.pronunciation || ''}"
                                   style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                        </div>
                    </div>
                </div>
                
                <div style="display: flex; gap: 12px; margin-top: 24px; padding-top: 24px; border-top: 1px solid var(--border);">
                    <button type="button" class="btn" style="flex: 1;" onclick="document.getElementById('wordModal').classList.remove('active')">
                        Cancel
                    </button>
                    <button type="submit" class="btn btn-primary" style="flex: 1;">
                        <i class="fas fa-save"></i> Save Word
                    </button>
                </div>
            </form>
        `;
        
        const form = document.getElementById('wordForm');
        form.onsubmit = (e) => {
            e.preventDefault();
            this.saveWordFromForm();
        };
        
        modal.classList.add('active');
        document.getElementById('formWord').focus();
    }
    
    async saveWordFromForm() {
        const wordData = {
            word: document.getElementById('formWord').value.trim(),
            definition: document.getElementById('formDefinition').value.trim(),
            partOfSpeech: document.getElementById('formPartOfSpeech').value,
            difficulty: document.getElementById('formDifficulty').value,
            pronunciation: document.getElementById('formPronunciation').value.trim(),
            examples: document.getElementById('formExamples').value.split('\n').filter(e => e.trim()),
            synonyms: document.getElementById('formSynonyms').value.split(',').map(s => s.trim()).filter(s => s),
            antonyms: document.getElementById('formAntonyms').value.split(',').map(a => a.trim()).filter(a => a),
            source: 'Manual Entry'
        };
        
        const savedWord = await this.addWord(wordData);
        if (savedWord) document.getElementById('wordModal').classList.remove('active');
    }
    
    async addWord(wordData) {
        const newWord = {
            id: Date.now() + Math.random(),
            ...wordData,
            mastered: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        
        const saved = await this.saveRemoteOperation(
            { operation: 'upsert', word: newWord },
            [...this.words, newWord],
            `"${newWord.word}" sent to GitHub Actions`
        );
        if (!saved) return null;
        return newWord;
    }
    
    async toggleMastered(wordId) {
        const word = this.words.find(w => w.id === wordId);
        if (word) {
            const updatedWord = {
                ...word,
                mastered: !word.mastered,
                updatedAt: new Date().toISOString()
            };
            const nextWords = this.words.map(item => item.id === wordId ? updatedWord : item);
            await this.saveRemoteOperation(
                { operation: 'upsert', word: updatedWord },
                nextWords,
                `"${word.word}" update sent to GitHub Actions`
            );
        }
    }
    
    async deleteWord(wordId) {
        const word = this.words.find(w => w.id === wordId);
        if (!word) return;
        
        if (confirm(`Delete "${word.word}" from your dictionary?`)) {
            const nextWords = this.words.filter(w => w.id !== wordId);
            const saved = await this.saveRemoteOperation(
                { operation: 'delete', wordId },
                nextWords,
                `Delete of "${word.word}" sent to GitHub Actions`
            );
            if (saved) document.getElementById('wordModal').classList.remove('active');
        }
    }
    
    viewWord(wordId) {
        const word = this.words.find(w => w.id === wordId);
        if (!word) return;
        
        const modal = document.getElementById('wordModal');
        const modalBody = document.getElementById('wordModalBody');
        
        modalBody.innerHTML = `
            <div class="word-detail">
                <div class="word-main">
                    <h1 class="word-title-large">${word.word}</h1>
                    
                    <div class="word-meta-grid">
                        <div class="meta-item">
                            <div class="meta-icon">
                                <i class="fas fa-layer-group"></i>
                            </div>
                            <div class="meta-content">
                                <h4>Part of Speech</h4>
                                <p>${word.partOfSpeech}</p>
                            </div>
                        </div>
                        
                        <div class="meta-item">
                            <div class="meta-icon">
                                <i class="fas fa-bolt"></i>
                            </div>
                            <div class="meta-content">
                                <h4>Difficulty</h4>
                                <p><span class="word-badge ${word.difficulty}">${word.difficulty}</span></p>
                            </div>
                        </div>
                        
                        <div class="meta-item">
                            <div class="meta-icon">
                                <i class="fas fa-star"></i>
                            </div>
                            <div class="meta-content">
                                <h4>Status</h4>
                                <p><span class="word-badge ${word.mastered ? 'mastered' : ''}">${word.mastered ? 'Mastered' : 'Learning'}</span></p>
                            </div>
                        </div>
                        
                        <div class="meta-item">
                            <div class="meta-icon">
                                <i class="fas fa-calendar"></i>
                            </div>
                            <div class="meta-content">
                                <h4>Added</h4>
                                <p>${new Date(word.createdAt).toLocaleDateString()}</p>
                            </div>
                        </div>
                    </div>
                    
                    <div class="definition-box">
                        <h3>Definition</h3>
                        <div class="definition-content">${word.definition}</div>
                    </div>
                </div>
                
                <div class="word-sidebar">
                    ${word.pronunciation ? `
                    <div>
                        <h3 style="font-size: 16px; margin-bottom: 12px; color: var(--text-2);">
                            <i class="fas fa-volume-up"></i> Pronunciation
                        </h3>
                        <p style="font-size: 18px; font-family: monospace;">${word.pronunciation}</p>
                    </div>
                    ` : ''}
                    
                    ${word.examples.length > 0 ? `
                    <div>
                        <h3 style="font-size: 16px; margin-bottom: 12px; color: var(--text-2);">
                            <i class="fas fa-comment"></i> Examples
                        </h3>
                        <div class="examples-list">
                            ${word.examples.map(ex => `<div class="example-item">${ex}</div>`).join('')}
                        </div>
                    </div>
                    ` : ''}
                    
                    ${word.synonyms.length > 0 || word.antonyms.length > 0 ? `
                    <div class="synonyms-antonyms">
                        ${word.synonyms.length > 0 ? `
                        <div>
                            <h3 style="font-size: 16px; margin-bottom: 12px; color: var(--text-2);">
                                <i class="fas fa-sync-alt"></i> Synonyms
                            </h3>
                            <div class="tags-container">
                                ${word.synonyms.map(syn => `<span class="ai-tag synonym">${syn}</span>`).join('')}
                            </div>
                        </div>
                        ` : ''}
                        
                        ${word.antonyms.length > 0 ? `
                        <div>
                            <h3 style="font-size: 16px; margin-bottom: 12px; color: var(--text-2);">
                                <i class="fas fa-random"></i> Antonyms
                            </h3>
                            <div class="tags-container">
                                ${word.antonyms.map(ant => `<span class="ai-tag antonym">${ant}</span>`).join('')}
                            </div>
                        </div>
                        ` : ''}
                    </div>
                    ` : ''}
                    
                    <div style="margin-top: auto;">
                        <div style="display: flex; gap: 12px;">
                            <button class="btn ${word.mastered ? 'btn-warning' : 'btn-success'}" onclick="dictionary.toggleMastered(${word.id})" style="flex: 1;">
                                <i class="fas fa-star"></i> ${word.mastered ? 'Unmark Mastered' : 'Mark as Mastered'}
                            </button>
                            <button class="btn btn-danger" onclick="dictionary.deleteWord(${word.id})" style="flex: 1;">
                                <i class="fas fa-trash"></i> Delete
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        modal.classList.add('active');
    }
    
    // ===== UI RENDERING =====
    renderWordList(search = '') {
        const grid = document.getElementById('wordsGrid');
        const emptyState = document.getElementById('emptyState');
        
        let filteredWords = this.words.filter(word => {
            if (search) {
                const searchLower = search.toLowerCase();
                if (!word.word.toLowerCase().includes(searchLower) && 
                    !word.definition.toLowerCase().includes(searchLower)) {
                    return false;
                }
            }
            
            switch(this.currentFilter) {
                case 'mastered': return word.mastered;
                case 'learning': return !word.mastered;
                case 'difficult': return word.difficulty === 'hard';
                case 'recent': 
                    const weekAgo = new Date();
                    weekAgo.setDate(weekAgo.getDate() - 7);
                    return new Date(word.createdAt) > weekAgo;
                default: return true;
            }
        });
        
        filteredWords.sort((a, b) => a.word.localeCompare(b.word));
        
        if (filteredWords.length === 0) {
            grid.innerHTML = '';
            emptyState.classList.add('active');
            return;
        }
        
        emptyState.classList.remove('active');
        
        grid.innerHTML = filteredWords.map(word => `
            <div class="word-card" onclick="dictionary.viewWord(${word.id})">
                <div class="word-header">
                    <h3 class="word-title">${word.word}</h3>
                    <span class="word-badge ${word.difficulty}">${word.difficulty}</span>
                </div>
                <p class="word-definition">${word.definition}</p>
                <div class="word-footer">
                    <div class="word-meta">
                        <span class="word-tag">${word.partOfSpeech}</span>
                        ${word.mastered ? '<span class="word-tag" style="background: rgba(59,130,246,0.1); color: var(--info);">Mastered</span>' : ''}
                    </div>
                    <div class="word-actions">
                        <button class="btn-icon" onclick="event.stopPropagation(); dictionary.toggleMastered(${word.id})" title="${word.mastered ? 'Unmark mastered' : 'Mark as mastered'}">
                            <i class="fas fa-star" style="${word.mastered ? 'color: var(--info);' : 'color: var(--text-3);'}"></i>
                        </button>
                        <button class="btn-icon" onclick="event.stopPropagation(); dictionary.deleteWord(${word.id})" title="Delete">
                            <i class="fas fa-trash" style="color: var(--danger);"></i>
                        </button>
                    </div>
                </div>
            </div>
        `).join('');
    }
    
    setFilter(filter) {
        this.currentFilter = filter;
        
        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.filter === filter);
        });
        
        this.renderWordList(document.getElementById('searchInput').value);
    }
    
    updateStats() {
        document.getElementById('totalWords').textContent = this.words.length;
        
        const mastered = this.words.filter(w => w.mastered).length;
        document.getElementById('masteredWords').textContent = mastered;
        
        const weekAgo = new Date();
        weekAgo.setDate(weekAgo.getDate() - 7);
        const recent = this.words.filter(w => new Date(w.createdAt) > weekAgo).length;
        document.getElementById('recentWords').textContent = recent;
        
        const difficult = this.words.filter(w => w.difficulty === 'hard').length;
        document.getElementById('difficultWords').textContent = difficult;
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
    
    // ===== THEME =====
    setupTheme() {
        document.body.classList.remove('dark-theme');
    }
    
    toggleTheme() {
        const isDark = document.body.classList.toggle('dark-theme');
        
        const icon = document.querySelector('#themeToggle i');
        if (icon) {
            icon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
        }
        
        this.showToast(`Switched to ${isDark ? 'dark' : 'light'} theme`, 'info');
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
    showToast(message, type = 'info') {
        const container = document.getElementById('toastContainer') || this.createToastContainer();
        
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `
            <i class="fas fa-${type === 'success' ? 'check-circle' : type === 'error' ? 'exclamation-circle' : 'info-circle'}"></i>
            <div>${message}</div>
        `;
        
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