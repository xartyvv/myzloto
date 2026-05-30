// --- STATE ---
let currentPlayingTrackMeta = null;
let project = {
    settings: { randomizeBoard: true },
    rubrics: [], 
    tracksMeta: {}, 
    tickets: []
};

let runtimeFiles = {}; // K: fileName, V: { audio, video, lrc }
let currentActiveRubricTab = null;

let currentAudioUrl = null;
let currentVideoUrl = null;
let currentImgUrl = null;
let currentLrcData = []; 

// --- ДВИЖОК АВТОСОХРАНЕНИЯ ---
let projectFileHandle = null;

async function toggleAutosave() {
    if (projectFileHandle) {
        projectFileHandle = null; // Выключаем
        document.getElementById('btn-autosave').innerHTML = '🔄 Автосейв: ВЫКЛ';
        document.getElementById('btn-autosave').style.background = '#2E8B57';
    } else {
        try {
            // Включаем: просим пользователя выбрать файл для непрерывной записи
            projectFileHandle = await window.showSaveFilePicker({
                suggestedName: 'music_loto_project_autosave.json',
                types: [{ description: 'JSON файл проекта', accept: {'application/json': ['.json']} }]
            });
            document.getElementById('btn-autosave').innerHTML = '🔄 Автосейв: ВКЛ';
            document.getElementById('btn-autosave').style.background = '#ff4d4d'; // Красный значит идет запись
            autoSaveProject(); // Делаем стартовое сохранение
        } catch (e) {
            console.log("Автосохранение отменено пользователем");
        }
    }
}

async function autoSaveProject() {
    if (!projectFileHandle) return; // Если функция выключена, ничего не делаем
    try {
        const writable = await projectFileHandle.createWritable();
        await writable.write(JSON.stringify(project));
        await writable.close();
    } catch (e) {
        console.error("Ошибка автосохранения. Возможно, нет прав на файл.", e);
    }
}

function switchTab(panelId) {
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.tab-btn, .settings-gear-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(panelId).classList.add('active');
    
    if (panelId === 'settings-panel') {
        document.getElementById('ui-btn-settings').classList.add('active');
    } else {
        event.currentTarget.classList.add('active');
    }
}

function cleanTitleString(str) {
    return str.replace(/^[\d\s\-\.\_]+/, '').trim();
}

// --- УПРАВЛЕНИЕ ПРОЕКТОМ (SAVE/LOAD) ---
function saveProject() {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(project));
    const dl = document.createElement('a');
    dl.setAttribute("href", dataStr);
    dl.setAttribute("download", "music_loto_project.json");
    document.body.appendChild(dl);
    dl.click();
    dl.remove();
}

function loadProject(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const parsed = JSON.parse(e.target.result);
            if(parsed.rubrics) {
                project = parsed;
                runtimeFiles = {}; // Сброс файлов, их нужно загрузить заново
                document.getElementById('setting-randomize').checked = project.settings.randomizeBoard;
                renderSettingsUI();
                refreshGameBoard();
                refreshSettingsList();
                renderTickets();
                updateTicketRubricSelect();
                alert("Проект успешно загружен! ВАЖНО: Пожалуйста, заново выберите папки с треками для каждой рубрики в настройках, чтобы восстановить медиафайлы.");
            }
        } catch (err) { alert("Ошибка чтения файла проекта."); }
    };
    reader.readAsText(file);
}

function applyGlobalSettings() {
    project.settings.randomizeBoard = document.getElementById('setting-randomize').checked;
    const btnForce = document.getElementById('btn-force-randomize');
    if(btnForce) {
        btnForce.disabled = !project.settings.randomizeBoard;
        btnForce.style.opacity = project.settings.randomizeBoard ? '1' : '0.5';
    }
    recalculateUIDs();
    refreshGameBoard();
    refreshSettingsList();
    autoSaveProject();
}

function forceRandomizeUIDs() {
    if(!project.settings.randomizeBoard) return;
    recalculateUIDs();
    refreshGameBoard();
    refreshSettingsList();
}
// --- УПРАВЛЕНИЕ РУБРИКАМИ ---
function addRubric() {
    const name = prompt("Введите название рубрики (например, 'Русский Поп'):");
    if (!name || name.trim() === "") return;
    const id = 'rubric_' + Date.now();
    const colorIndex = project.rubrics.length % 5;
    project.rubrics.push({ id, name, colorIndex });
    renderSettingsUI();
    updateTicketRubricSelect();
    refreshGameBoard();
    autoSaveProject();
}

function removeRubric(id) {
    if(confirm("Удалить рубрику? Все треки и билеты для неё будут удалены.")) {
        project.rubrics = project.rubrics.filter(r => r.id !== id);
        Object.keys(project.tracksMeta).forEach(k => {
            if(project.tracksMeta[k].rubricId === id) delete project.tracksMeta[k];
        });
        project.tickets = project.tickets.filter(t => t.rubricId !== id);
        renderSettingsUI();
        updateTicketRubricSelect();
        recalculateUIDs();
        refreshGameBoard();
        refreshSettingsList();
        renderTickets();
        autoSaveProject();
    }
}

function renderSettingsUI() {
    const container = document.getElementById('dynamic-rubrics');
    container.innerHTML = '';
    project.rubrics.forEach(rub => {
        const box = document.createElement('div');
        box.className = `category-box cat-color-${rub.colorIndex}`;
        box.style.border = "3px solid #000"; 
        box.style.boxShadow = "4px 4px 0 #000";
        
        let loadedCount = Object.values(project.tracksMeta).filter(t => t.rubricId === rub.id).length;
        let actualFilesCount = Object.values(runtimeFiles).filter(f => f.rubricId === rub.id).length;
        let statusText = actualFilesCount > 0 ? `<span style="color:green">✔ Файлы загружены</span>` : `<span style="color:red">⚠ Ожидает файлы (${loadedCount} треков в памяти)</span>`;

        box.innerHTML = `
            <h3><span>📁 ${rub.name}</span><button class="delete-cat-btn" onclick="removeRubric('${rub.id}')">Удалить</button></h3>
            <div style="margin-bottom:10px; font-weight:bold;">${statusText}</div>
            <input type="file" id="file_${rub.id}" webkitdirectory directory multiple onchange="processCategoryFiles('${rub.id}')">
        `;
        container.appendChild(box);
    });
}

// --- ОБРАБОТКА ФАЙЛОВ ---
function processCategoryFiles(rubricId) {
    const input = document.getElementById(`file_${rubricId}`);
    const files = input.files;
    
    // Очищаем старые runtime файлы для этой рубрики
    for(let key in runtimeFiles) {
        if(runtimeFiles[key].rubricId === rubricId) delete runtimeFiles[key];
    }

    const map = new Map(); 
    Array.from(files).forEach(file => {
        if (file.name.startsWith('.')) return; 
        const lastDot = file.name.lastIndexOf('.');
        if (lastDot === -1) return;
        
        const baseName = file.name.substring(0, lastDot);
        const ext = file.name.substring(lastDot).toLowerCase();
        
        if (!map.has(baseName)) map.set(baseName, { fileName: baseName, rubricId });
        const entry = map.get(baseName);
        
        if (['.mp3', '.flac', '.wav'].includes(ext)) entry.audio = file;
        if (['.mp4', '.webm'].includes(ext)) entry.video = file;
        if (['.lrc'].includes(ext)) entry.lrc = file;
    });

    for (let [key, val] of map.entries()) {
        if (val.audio) {
            const cleanTitle = cleanTitleString(val.fileName);
            
            // Сохраняем File объекты в runtime
            runtimeFiles[key] = {
                rubricId: val.rubricId,
                audio: val.audio,
                video: val.video || null,
                lrc: val.lrc || null,
                coverUrl: null
            };

            // Если в meta нет этого трека, создаем
            if (!project.tracksMeta[key]) {
                project.tracksMeta[key] = {
                    fileName: key,
                    rubricId: val.rubricId,
                    title: cleanTitle,
                    artist: "",
                    offsetSec: 0,
                    videoFormat: val.lrc ? '9 / 16' : '16 / 9'
                };
            } else {
                // Обновляем рубрику на всякий случай
                project.tracksMeta[key].rubricId = val.rubricId;
            }
            
            // Асинхронно читаем теги для новых файлов
            window.jsmediatags.read(val.audio, {
                onSuccess: function(tag) {
                    if(tag.tags.title) project.tracksMeta[key].title = cleanTitleString(tag.tags.title);
                    if(tag.tags.artist) project.tracksMeta[key].artist = tag.tags.artist;
                    
                    if(tag.tags.picture) {
                        try {
                            const byteArray = new Uint8Array(tag.tags.picture.data);
                            const blob = new Blob([byteArray], { type: tag.tags.picture.format });
                            runtimeFiles[key].coverUrl = URL.createObjectURL(blob);
                        } catch(e) {}
                    }
                    refreshSettingsList(); 
                    autoSaveProject();
                }
            });
        }
    }
    recalculateUIDs();
    renderSettingsUI(); // Обновить статус "Загружено"
    refreshSettingsList();
    refreshGameBoard();
    updateTicketMaxInfo();
    autoSaveProject();
}

// РАСПРЕДЕЛЕНИЕ СКВОЗНЫХ НОМЕРОВ
function recalculateUIDs() {
    let currentUid = 1;
    
    project.rubrics.forEach(rub => {
        // Берем треки рубрики
        let tracksInRubric = Object.values(project.tracksMeta).filter(t => t.rubricId === rub.id);
        
        // Сортируем (базово по имени)
        tracksInRubric.sort((a, b) => a.fileName.localeCompare(b.fileName));

        // Если рандом включен, перемешиваем МАССИВ перед выдачей UID
        if(project.settings.randomizeBoard) {
            tracksInRubric = scrambleArray(tracksInRubric);
        }

        // Выдаем сквозные UID
        tracksInRubric.forEach(t => {
            t.uid = currentUid++;
        });
    });
}

function updateTrackOffset(fileName, val) {
    if (project.tracksMeta[fileName]) project.tracksMeta[fileName].offsetSec = parseInt(val) || 0;
    autoSaveProject();
}

function updateTrackVideoFormat(fileName, is16by9) {
    if (project.tracksMeta[fileName]) project.tracksMeta[fileName].videoFormat = is16by9 ? '16 / 9' : '9 / 16';
    autoSaveProject();
}

function refreshSettingsList() {
    const container = document.getElementById('loaded-tracks-list');
    container.innerHTML = '';
    let tracks = Object.values(project.tracksMeta);
    
    if (tracks.length === 0) {
        container.innerHTML = '<div style="padding:20px; text-align:center; color:#666; font-weight:bold;">Список пуст.</div>';
        return;
    }

    const searchQuery = document.getElementById('track-search-input')?.value.toLowerCase() || '';
    if(searchQuery) {
        tracks = tracks.filter(t => 
            t.title.toLowerCase().includes(searchQuery) || 
            (t.artist && t.artist.toLowerCase().includes(searchQuery)) || 
            t.uid.toString() === searchQuery
        );
    }
    
    if (tracks.length === 0) {
        container.innerHTML = '<div style="padding:20px; text-align:center; color:#666; font-weight:bold;">По вашему запросу ничего не найдено.</div>';
        return;
    }

    tracks.sort((a,b) => a.uid - b.uid).forEach(item => {
        const rub = project.rubrics.find(c => c.id === item.rubricId);
        const rubName = rub ? rub.name : 'Неизвестно';
        const runFile = runtimeFiles[item.fileName];
        
        const row = document.createElement('div');
        row.className = 'track-row';
        
        let badges = '';
        if(!runFile) badges += '<span style="background:red; color:white; padding: 2px 6px; border-radius:8px; font-size:0.8rem; border:2px solid #000;">Файл не загружен</span>';
        else {
            if(runFile.video) badges += '<span class="badge-video">📹 Видео</span>';
            if(runFile.lrc) badges += '<span class="badge-lrc">📝 Текст</span>';
        }
        
        const dispArtist = item.artist ? `${item.artist} — ` : '';
        
        let controlsHtml = `
            <div class="control-block">
                <label>Старт (с):</label>
                <input type="number" value="${item.offsetSec}" onchange="updateTrackOffset('${item.fileName}', this.value)" min="0">
            </div>
        `;
        
        if (runFile && runFile.video) {
            const is16 = item.videoFormat === '16 / 9';
            controlsHtml = `
                <div class="control-block" style="flex-direction: row; align-items: center; gap: 10px; margin-right: 15px;">
                    <label style="margin:0;">9:16</label>
                    <label class="switch">
                        <input type="checkbox" ${is16 ? 'checked' : ''} onchange="updateTrackVideoFormat('${item.fileName}', this.checked)">
                        <span class="slider"></span>
                    </label>
                    <label style="margin:0;">16:9</label>
                </div>
            ` + controlsHtml;
        }
        
        // Измененный кусок с выделенным фиолетовым бейджем номера
        row.innerHTML = `
            <div class="info">
                <strong style="font-size:1.1rem; display:flex; align-items:center;">
                    <span style="background: var(--c-purple); color: white; padding: 4px 10px; border-radius: 8px; border: 2px solid #000; margin-right: 10px;">№ ${item.uid}</span>
                    ${dispArtist}${item.title}
                </strong>
                <div class="track-meta-badges" style="margin-top: 5px;">${badges} <span style="color:#666; font-weight:bold; margin-left:5px;">(${rubName})</span></div>
            </div>
            <div class="controls">
                ${controlsHtml}
            </div>
        `;
        container.appendChild(row);
    });
}

// --- ИГРОВОЕ ПОЛЕ ---
function refreshGameBoard() {
    const tabsContainer = document.getElementById('rubric-tabs-container');
    const boardContainer = document.getElementById('dynamic-board');
    tabsContainer.innerHTML = '';
    boardContainer.innerHTML = '';
    
    if (project.rubrics.length === 0) {
        boardContainer.innerHTML = '<div style="color: #666; font-weight: bold;">Создайте рубрику в настройках.</div>';
        currentActiveRubricTab = null;
        updateTicketStatus();
        return;
    }

    project.rubrics.forEach((rub, index) => {
        // Создаем вкладку
        const tab = document.createElement('div');
        tab.className = `rubric-tab ${index === 0 ? 'active' : ''}`;
        tab.textContent = rub.name;
        tab.onclick = () => activateRubricBoard(rub.id, tab);
        tabsContainer.appendChild(tab);

        // Создаем доску
        const board = document.createElement('div');
        board.className = `rubric-board ${index === 0 ? 'active' : ''}`;
        board.id = `board_${rub.id}`;
        
        // Получаем и сортируем треки ПО НОМЕРУ UID (они уже отрандомизированы логически)
        let catTracks = Object.values(project.tracksMeta).filter(t => t.rubricId === rub.id);
        catTracks.sort((a, b) => a.uid - b.uid);
        
        if (catTracks.length > 0) {
            const grid = document.createElement('div');
            grid.className = 'numbers-grid';
            catTracks.forEach(track => {
                const btn = document.createElement('button');
                btn.className = `num-cell cat-color-${rub.colorIndex}`;
                btn.textContent = track.uid;
                // Проверяем, сыгран ли трек
                let isPlayed = false;
                project.tickets.forEach(ticket => {
                    if(ticket.matched.includes(track.uid)) isPlayed = true;
                });
                if(isPlayed) btn.classList.add('played');

                btn.onclick = () => {
                    if(!runtimeFiles[track.fileName]) {
                        alert("Медиафайл не загружен! Перейдите в настройки и выберите папку для этой рубрики.");
                        return;
                    }
                    launchPlayerModal(track, btn);
                };
                grid.appendChild(btn);
            });
            board.appendChild(grid);
        } else {
            board.innerHTML = '<div style="color:#666; font-weight:bold;">В этой рубрике нет треков.</div>';
        }
        boardContainer.appendChild(board);
        
        if(index === 0) currentActiveRubricTab = rub.id;
    });
}

function activateRubricBoard(rubricId, tabElement) {
    document.querySelectorAll('.rubric-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.rubric-board').forEach(b => b.classList.remove('active'));
    tabElement.classList.add('active');
    document.getElementById(`board_${rubricId}`).classList.add('active');
    currentActiveRubricTab = rubricId;
    updateTicketStatus(); // Добавлен автоматический триггер статусов
}
// --- БИЛЕТЫ ---
function updateTicketRubricSelect() {
    const select = document.getElementById('ticket-rubric-select');
    if (!select) return;
    select.innerHTML = '';
    
    project.rubrics.forEach(rub => {
        const opt = document.createElement('option');
        opt.value = rub.id;
        opt.textContent = rub.name;
        select.appendChild(opt);
    });
    updateTicketMaxInfo();
}

function updateTicketMaxInfo() {
    const select = document.getElementById('ticket-rubric-select');
    const infoEl = document.getElementById('ticket-max-info');
    const maxCombinationsEl = document.getElementById('ticket-max-combinations');
    const balancedSettings = document.getElementById('balanced-mode-settings');

    if(!select || !select.value) {
        if(infoEl) infoEl.textContent = 'Доступно треков: 0';
        if(maxCombinationsEl) maxCombinationsEl.textContent = 'Доступно для генерации: 0';
        if(balancedSettings) balancedSettings.style.display = 'none';
        return;
    }
    const rubricId = select.value;
    const count = Object.values(project.tracksMeta).filter(t => t.rubricId === rubricId).length;
    if(infoEl) infoEl.textContent = `Доступно треков: ${count}`;

    const tracksReq = parseInt(document.getElementById('ticket-tracks-total').value) || 15;
    const mode = document.getElementById('ticket-unique-mode')?.value || 'combinations';
    
    if(balancedSettings) balancedSettings.style.display = (mode === 'balanced') ? 'block' : 'none';

    let maxUnique = 0;
    if (mode === 'strict') {
        maxUnique = Math.floor(count / tracksReq);
        if(maxCombinationsEl) maxCombinationsEl.textContent = `Доступно для генерации: ${maxUnique}`;
    } else if (mode === 'balanced') {
        if(maxCombinationsEl) maxCombinationsEl.textContent = `Доступно: Зависит от настроек пересечения`;
    } else {
        maxUnique = getCombinationsCount(count, tracksReq);
        if(maxCombinationsEl) maxCombinationsEl.textContent = `Доступно для генерации: ${maxUnique}`;
    }
    
    renderTickets(); 
}

// Комбинаторика для проверки уникальности
function getCombinationsCount(n, k) {
    if (k > n) return 0;
    let result = 1;
    for(let i = 1; i <= k; i++) result = result * (n - i + 1) / i;
    return result;
}

function generateBingoTickets() {
    const rubricId = document.getElementById('ticket-rubric-select').value;
    if(!rubricId) { alert("Создайте рубрику!"); return; }

    const rows = parseInt(document.getElementById('ticket-rows').value) || 5;
    const cols = parseInt(document.getElementById('ticket-cols').value) || 5;
    const tracksReq = parseInt(document.getElementById('ticket-tracks-total').value) || 15;
    let qty = parseInt(document.getElementById('ticket-qty').value) || 1;
    const mode = document.getElementById('ticket-unique-mode')?.value || 'combinations';
    const totalCells = rows * cols;

    if (tracksReq > totalCells) { alert(`Слишком много треков (${tracksReq}) для сетки (${totalCells}).`); return; }

    const pool = Object.values(project.tracksMeta).filter(t => t.rubricId === rubricId).map(t => t.uid);
    
    let maxUnique = 0;
    if (mode === 'strict') {
        maxUnique = Math.floor(pool.length / tracksReq);
    } else {
        maxUnique = getCombinationsCount(pool.length, tracksReq);
    }

    if (qty > maxUnique && mode !== 'balanced') {
        alert(`В выбранном режиме доступно только ${maxUnique} уникальных билетов. Количество уменьшено автоматически.`);
        qty = maxUnique;
    }
    if (qty === 0) return;

    // Удаляем старые билеты только для текущей рубрики
    project.tickets = project.tickets.filter(t => t.rubricId !== rubricId);
    
    // Сбрасываем сыгранные треки на поле только для текущей рубрики
    const board = document.getElementById(`board_${rubricId}`);
    if(board) {
        board.querySelectorAll('.num-cell').forEach(btn => btn.classList.remove('played'));
    }

    const newTickets = [];
    let attempts = 0;

    if (mode === 'strict') {
        const scrambledPool = scrambleArray(pool);
        for (let i = 0; i < qty; i++) {
            let selected = scrambledPool.slice(i * tracksReq, (i + 1) * tracksReq);
            selected.sort((a,b)=>a-b);
            
            let cellContents = [];
            for (let j = 0; j < totalCells; j++) cellContents.push(j < selected.length ? selected[j] : "");
            cellContents = scrambleArray(cellContents);

            newTickets.push({ 
                id: newTickets.length + 1, 
                techId: 'tkt_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
                rubricId: rubricId, grid: cellContents, numbers: selected, matched: [], 
                rowsCount: rows, colsCount: cols, totalTracksCount: tracksReq 
            });
        }
    } else if (mode === 'balanced') {
        const maxOverlap = parseInt(document.getElementById('ticket-max-overlap').value) || 2;
        while(newTickets.length < qty && attempts < 30000) {
            attempts++;
            let selected = scrambleArray(pool).slice(0, tracksReq);
            selected.sort((a,b)=>a-b);
            
            let isOk = true;
            for (let existing of newTickets) {
                let overlap = 0;
                for (let n of selected) {
                    if (existing.numbers.includes(n)) overlap++;
                }
                if (overlap > maxOverlap) { isOk = false; break; }
            }
            
            if(isOk) {
                let cellContents = [];
                for (let j = 0; j < totalCells; j++) cellContents.push(j < selected.length ? selected[j] : "");
                cellContents = scrambleArray(cellContents);

                newTickets.push({ 
                    id: newTickets.length + 1, 
                    techId: 'tkt_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
                    rubricId: rubricId, grid: cellContents, numbers: selected, matched: [], 
                    rowsCount: rows, colsCount: cols, totalTracksCount: tracksReq 
                });
            }
        }
    } else {
        const generatedSets = new Set();
        while(newTickets.length < qty && attempts < 20000) {
            attempts++;
            let selected = scrambleArray(pool).slice(0, tracksReq);
            selected.sort((a,b)=>a-b);
            const key = selected.join(',');
            
            if(!generatedSets.has(key)) {
                generatedSets.add(key);
                let cellContents = [];
                for (let j = 0; j < totalCells; j++) cellContents.push(j < selected.length ? selected[j] : "");
                cellContents = scrambleArray(cellContents);

                newTickets.push({ 
                    id: newTickets.length + 1, 
                    techId: 'tkt_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
                    rubricId: rubricId, grid: cellContents, numbers: selected, matched: [], 
                    rowsCount: rows, colsCount: cols, totalTracksCount: tracksReq 
                });
            }
        }
    }

    project.tickets = project.tickets.concat(newTickets);
    renderTickets();
    updateTicketStatus();
    updateTicketMaxInfo();
    autoSaveProject();
}

function renderTickets() {
    const output = document.getElementById('tickets-output');
    if(!output) return;
    output.innerHTML = '';
    
    const viewMode = document.querySelector('input[name="ticket-view-mode"]:checked')?.value || 'titles';
    output.className = 'cards-print-grid ' + (viewMode === 'numbers' ? 'view-numbers' : 'view-titles');
    
    // Фильтрация билетов для отображения только выбранной рубрики
    const currentRubricId = document.getElementById('ticket-rubric-select')?.value;
    const ticketsToRender = currentRubricId ? project.tickets.filter(t => t.rubricId === currentRubricId) : project.tickets;

    ticketsToRender.forEach(ticket => {
        const rubName = project.rubrics.find(r => r.id === ticket.rubricId)?.name || 'Неизвестно';
        const ticketNode = document.createElement('div');
        ticketNode.className = 'bingo-ticket';
        ticketNode.innerHTML = `<div class="ticket-header">БИЛЕТ №${ticket.id} <br><span style="font-size:0.8rem; color:#666;">(${rubName})</span><div style="font-size:0.5rem; color:#ccc; margin-top:5px; font-weight:normal;">ID: ${ticket.techId || ''}</div></div>`;
        
        const gridNode = document.createElement('div');
        gridNode.className = 'ticket-grid';
        gridNode.style.gridTemplateColumns = `repeat(${ticket.colsCount}, minmax(0, 1fr))`;
        
        ticket.grid.forEach(cellVal => {
            const cell = document.createElement('div');
            if (cellVal === "") {
                cell.className = 'ticket-cell empty-cell';
            } else {
                cell.className = 'ticket-cell';
                cell.setAttribute('data-track-uid', cellVal);
                if (ticket.matched.includes(cellVal)) cell.classList.add('matched-cell');
                
                const trackMeta = Object.values(project.tracksMeta).find(t => t.uid === cellVal);
                const trackTitle = trackMeta ? trackMeta.title : 'Неизвестно';
                
                cell.innerHTML = `
                    <span class="ticket-cell-number">${cellVal}</span>
                    <span class="ticket-cell-title">${trackTitle}</span>
                `;
            }
            gridNode.appendChild(cell);
        });
        ticketNode.appendChild(gridNode);
        output.appendChild(ticketNode);
    });
}

function toggleTicketView() {
    renderTickets();
}

function clearTickets() {
    if(confirm("Удалить ВСЕ сгенерированные билеты?")) {
        project.tickets = [];
        document.querySelectorAll('.num-cell').forEach(btn => btn.classList.remove('played'));
        renderTickets();
        updateTicketStatus();
    }
    autoSaveProject();
}

function updateTicketStatus() {
    const list = document.getElementById('ticket-status-list');
    if (!list) return;
    list.innerHTML = '';
    
    // Фильтруем билеты строго по активной рубрике на игровом поле
    if (!currentActiveRubricTab) {
        list.innerHTML = '<div style="color:#666; font-size: 1.1rem; font-weight: bold;">Ожидание активной рубрики...</div>';
        return;
    }

    const filtered = project.tickets.filter(t => t.rubricId === currentActiveRubricTab);

    if(filtered.length === 0) {
        list.innerHTML = '<div style="color:#666; font-size: 1.1rem; font-weight: bold;">Нет билетов для текущей рубрики.</div>';
        return;
    }

    const cardsStats = filtered.map(card => {
        let lines = 0;
        for (let r = 0; r < card.rowsCount; r++) {
            let rowHasNumbers = false, rowComplete = true;
            for (let c = 0; c < card.colsCount; c++) {
                let cellVal = card.grid[r * card.colsCount + c];
                if (cellVal !== "") {
                    rowHasNumbers = true;
                    if (!card.matched.includes(cellVal)) rowComplete = false;
                }
            }
            if (rowHasNumbers && rowComplete) lines++;
        }
        const isFull = card.matched.length === card.totalTracksCount;
        const score = (card.matched.length) + (lines * 100) + (isFull ? 10000 : 0);
        return { ...card, lines, isFull, score };
    });

    cardsStats.sort((a, b) => b.score - a.score);

    cardsStats.forEach(card => {
        const div = document.createElement('div');
        div.className = 'status-item';
        if (card.isFull) div.classList.add('winner-full');
        else if (card.lines > 0) div.classList.add('winner-line');

        let text = `Билет №${card.id}: совпадений ${card.matched.length}/${card.totalTracksCount}`;
        if (card.isFull) text += ' 👑 БИНГО!';
        else if (card.lines > 0) text += ` 🏆 Линий: ${card.lines}`;

        div.textContent = text;
        list.appendChild(div);
    });
}

// --- ПЛЕЕР ---
function parseLRC(text) {
    const lines = text.split('\n');
    const lrcData = [];
    const regex = /\[(\d{2}):(\d{2}(?:\.\d{1,3})?)\](.*)/;
    for (let line of lines) {
        const match = line.match(regex);
        if (match) {
            const min = parseInt(match[1]);
            const sec = parseFloat(match[2]);
            const txt = match[3].trim();
            if(txt) lrcData.push({ time: min * 60 + sec, text: txt });
        }
    }
    return lrcData;
}

function renderLyricsUI(lrcData) {
    const container = document.getElementById('lyrics-container');
    const contentArea = document.getElementById('modal-content-area');
    container.innerHTML = '';
    if (!lrcData || lrcData.length === 0) {
        contentArea.classList.add('no-lyrics');
        return;
    }
    contentArea.classList.remove('no-lyrics');
    lrcData.forEach((line, index) => {
        const div = document.createElement('div');
        div.className = 'lyric-line';
        div.id = 'lrc-line-' + index;
        div.textContent = line.text;
        div.onclick = () => { document.getElementById('global-audio-player').currentTime = line.time; };
        container.appendChild(div);
    });
}

const audioEl = document.getElementById('global-audio-player');
const playBtn = document.getElementById('custom-play-btn');
const timeCur = document.getElementById('custom-time-current');
const timeTot = document.getElementById('custom-time-total');
const progFill = document.getElementById('custom-progress-fill');
const progContainer = document.getElementById('custom-progress-container');

function restartFromOffset() {
    if(!currentPlayingTrackMeta) return;
    const t = currentPlayingTrackMeta.offsetSec;
    audioEl.currentTime = t;
    const fgVid = document.getElementById('modal-fg-video');
    const bgVid = document.getElementById('modal-bg-video');
    if (fgVid && !fgVid.paused) { fgVid.currentTime = t; bgVid.currentTime = t; }
}

function togglePlayerSettings() {
    const panel = document.getElementById('player-track-settings');
    panel.style.display = panel.style.display === 'flex' ? 'none' : 'flex';
    
    if(panel.style.display === 'flex' && currentPlayingTrackMeta) {
        document.getElementById('player-setting-offset').value = currentPlayingTrackMeta.offsetSec;
        
        const runFile = runtimeFiles[currentPlayingTrackMeta.fileName];
        if(runFile && runFile.video) {
            document.getElementById('player-setting-format-block').style.display = 'block';
            document.getElementById('player-setting-format').value = currentPlayingTrackMeta.videoFormat || '9 / 16';
        } else {
            document.getElementById('player-setting-format-block').style.display = 'none';
        }
    }
}

function updateCurrentTrackOffset(val) {
    if(!currentPlayingTrackMeta) return;
    const newOffset = parseInt(val) || 0;
    currentPlayingTrackMeta.offsetSec = newOffset;
    project.tracksMeta[currentPlayingTrackMeta.fileName].offsetSec = newOffset;
    refreshSettingsList();
    restartFromOffset(); // Применяем сразу
    autoSaveProject();
}

function updateCurrentTrackFormat(val) {
    if(!currentPlayingTrackMeta) return;
    currentPlayingTrackMeta.videoFormat = val;
    project.tracksMeta[currentPlayingTrackMeta.fileName].videoFormat = val;
    
    // Применяем пропорции в плеере немедленно
    document.getElementById('media-container').style.aspectRatio = val;
    refreshSettingsList();
    autoSaveProject();
}

function formatTime(seconds) {
    if(isNaN(seconds)) return "0:00";
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
}

playBtn.onclick = () => {
    if(audioEl.paused) { 
        audioEl.play(); 
        document.getElementById('modal-fg-video').play();
        document.getElementById('modal-bg-video').play();
        playBtn.textContent = '⏸'; 
    } else { 
        audioEl.pause(); 
        document.getElementById('modal-fg-video').pause();
        document.getElementById('modal-bg-video').pause();
        playBtn.textContent = '▶'; 
    }
};

progContainer.onclick = (e) => {
    const rect = progContainer.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const percent = Math.max(0, Math.min(1, clickX / rect.width));
    const targetTime = percent * audioEl.duration;
    if(audioEl.duration) {
        audioEl.currentTime = targetTime;
        document.getElementById('modal-fg-video').currentTime = targetTime;
        document.getElementById('modal-bg-video').currentTime = targetTime;
    }
};

audioEl.addEventListener('loadedmetadata', () => { timeTot.textContent = formatTime(audioEl.duration); });

audioEl.addEventListener('timeupdate', function() {
    timeCur.textContent = formatTime(this.currentTime);
    if(this.duration) progFill.style.width = `${(this.currentTime / this.duration) * 100}%`;

    if(!currentLrcData.length) return;
    const time = this.currentTime;
    let activeIdx = -1;
    for(let i = 0; i < currentLrcData.length; i++) {
        if(time >= currentLrcData[i].time - 0.3) activeIdx = i;
        else break;
    }
    if(activeIdx !== -1) {
        const currentActive = document.querySelector('.lyric-line.active');
        const newActive = document.getElementById('lrc-line-' + activeIdx);
        if(currentActive !== newActive) {
            if(currentActive) currentActive.classList.remove('active');
            if(newActive) {
                newActive.classList.add('active');
                const container = document.getElementById('lyrics-container');
                container.scrollTo({ top: newActive.offsetTop - container.clientHeight / 2 + newActive.clientHeight / 2, behavior: 'smooth' });
            }
        }
    }
});

async function launchPlayerModal(trackMeta, btn) {
    currentPlayingTrackMeta = trackMeta;
    document.getElementById('player-track-settings').style.display = 'none';
    document.body.classList.add('modal-open');
    const runFile = runtimeFiles[trackMeta.fileName];
    
    btn.classList.add('played');
    checkBingoAfterPlay(trackMeta.uid);

    const modal = document.getElementById('player-modal');
    const mediaContainer = document.getElementById('media-container');
    const fgImg = document.getElementById('modal-fg-img');
    const fgVid = document.getElementById('modal-fg-video');
    const bgImg = document.getElementById('modal-bg-img');
    const bgVid = document.getElementById('modal-bg-video');
    const fgPlaceholder = document.getElementById('modal-fg-placeholder');
    
    document.getElementById('modal-title').textContent = trackMeta.title;
    document.getElementById('modal-artist').textContent = trackMeta.artist;
    playBtn.textContent = '⏸';

    if(currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
    if(currentVideoUrl) URL.revokeObjectURL(currentVideoUrl);
    
    fgImg.classList.remove('active');
    fgVid.classList.remove('active');
    bgImg.classList.remove('active');
    bgVid.classList.remove('active');
    fgPlaceholder.classList.remove('active');
    
    modal.classList.add('show');
    currentLrcData = [];
    renderLyricsUI([]);

    // ЛОГИКА ФОРМАТА
    if (runFile.video) {
        // Если есть видео, берем формат из метаданных (переключатель 16:9 / 9:16)
        mediaContainer.style.aspectRatio = trackMeta.videoFormat || (runFile.lrc ? '9 / 16' : '16 / 9');
        currentVideoUrl = URL.createObjectURL(runFile.video);
        
        fgVid.src = currentVideoUrl;
        bgVid.src = currentVideoUrl;
        
        fgVid.load(); bgVid.load();
        fgVid.classList.add('active'); bgVid.classList.add('active');
        
        fgVid.currentTime = trackMeta.offsetSec; bgVid.currentTime = trackMeta.offsetSec;
        fgVid.play(); bgVid.play();
    } else {
        // Обложка ВСЕГДА 1:1
        mediaContainer.style.aspectRatio = "1 / 1";
        if(runFile.coverUrl) {
            fgImg.src = runFile.coverUrl;
            bgImg.src = runFile.coverUrl;
            fgImg.classList.add('active');
            bgImg.classList.add('active');
        } else {
            fgPlaceholder.classList.add('active');
        }
    }

    if (runFile.lrc) {
        const text = await runFile.lrc.text();
        currentLrcData = parseLRC(text);
        renderLyricsUI(currentLrcData);
    }

    currentAudioUrl = URL.createObjectURL(runFile.audio);
    audioEl.src = currentAudioUrl;
    audioEl.currentTime = trackMeta.offsetSec;
    audioEl.play();
}

function closePlayerModal() {
    document.body.classList.remove('modal-open');
    const modal = document.getElementById('player-modal');
    modal.classList.remove('show');
    setTimeout(() => {
        audioEl.pause();
        document.getElementById('modal-fg-video').pause();
        document.getElementById('modal-bg-video').pause();
    }, 300); 
}

function checkBingoAfterPlay(uid) {
    let updated = false;
    project.tickets.forEach(card => {
        if (card.numbers.includes(uid) && !card.matched.includes(uid)) {
            card.matched.push(uid);
            updated = true;
        }
    });
    document.querySelectorAll(`.ticket-cell[data-track-uid="${uid}"]`).forEach(el => el.classList.add('matched-cell'));
    if(updated) updateTicketStatus();
    autoSaveProject();
}

function scrambleArray(arr) {
    const target = [...arr];
    for (let i = target.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [target[i], target[j]] = [target[j], target[i]];
    }
    return target;
}
