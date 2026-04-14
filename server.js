const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const fetch = require('node-fetch');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname)); // Serve HTML files

// Cache configuration
const CACHE_DIR = path.join(__dirname, 'cache');
const CACHE_FILE = path.join(CACHE_DIR, 'software-versions.json');
const TRACKER_FILE = path.join(CACHE_DIR, 'update-tracker.json');
const CACHE_EXPIRY_HOURS = 24;

// Ensure cache directory exists
if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    console.log('📁 Cache directory created');
}

// Initialize tracker file if it doesn't exist
function initializeTracker() {
    if (!fs.existsSync(TRACKER_FILE)) {
        const tracker = {
            lastUpdate: null,
            nextScheduledUpdate: null,
            totalUpdates: 0,
            softwareUpdates: {}
        };
        fs.writeFileSync(TRACKER_FILE, JSON.stringify(tracker, null, 2));
        console.log('📊 Tracker file created');
    }
}

// Load cache from file
function loadcache() {
    try {
        if (fs.existsSync(CACHE_FILE)) {
            const data = fs.readFileSync(CACHE_FILE, 'utf8');
            return JSON.parse(data);
        }
    } catch (error) {
        console.error('❌ Error loading cache:', error);
    }
    return {};
}

// Save cache to file
function saveCache(data) {
    try {
        fs.writeFileSync(CACHE_FILE, JSON.stringify(data, null, 2));
        console.log('💾 Cache saved to file');
    } catch (error) {
        console.error('❌ Error saving cache:', error);
    }
}

// Update tracker
function updateTracker(softwareName, success = true) {
    try {
        const tracker = JSON.parse(fs.readFileSync(TRACKER_FILE, 'utf8'));
        tracker.lastUpdate = new Date().toISOString();
        tracker.nextScheduledUpdate = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1 hour
        tracker.totalUpdates = (tracker.totalUpdates || 0) + 1;
        
        if (softwareName) {
            tracker.softwareUpdates[softwareName] = {
                lastUpdate: new Date().toISOString(),
                status: success ? 'success' : 'failed'
            };
        }
        
        fs.writeFileSync(TRACKER_FILE, JSON.stringify(tracker, null, 2));
    } catch (error) {
        console.error('❌ Error updating tracker:', error);
    }
}

// Get tracker info
function getTrackerInfo() {
    try {
        if (fs.existsSync(TRACKER_FILE)) {
            return JSON.parse(fs.readFileSync(TRACKER_FILE, 'utf8'));
        }
    } catch (error) {
        console.error('❌ Error reading tracker:', error);
    }
    return null;
}

// Fetch from official sources
async function fetchPythonVersions() {
    try {
        const response = await fetch('https://www.python.org/ftp/');
        const html = await response.text();
        const regex = /python-(\d+\.\d+\.\d+)\//g;
        const versions = [];
        const seen = new Set();
        let match;
        
        while ((match = regex.exec(html)) !== null) {
            if (!seen.has(match[1])) {
                seen.add(match[1]);
                versions.push({
                    version: match[1],
                    date: 'python.org',
                    downloads: [
                        { name: 'Windows 64-bit', url: `https://www.python.org/ftp/python/${match[1]}/python-${match[1]}-amd64.exe` },
                        { name: 'Windows 32-bit', url: `https://www.python.org/ftp/python/${match[1]}/python-${match[1]}.exe` }
                    ],
                    html_url: 'https://www.python.org/downloads/'
                });
                if (versions.length >= 10) break;
            }
        }
        return versions;
    } catch (error) {
        console.error('❌ Error fetching Python versions:', error);
        return [];
    }
}

async function fetchNodeJSVersions() {
    try {
        const response = await fetch('https://nodejs.org/dist/index.json');
        const releases = await response.json();
        const ltsVersions = releases.filter(r => r.lts).slice(0, 10);
        
        return ltsVersions.map(release => ({
            version: release.version.replace('v', '') + ' LTS',
            date: new Date(release.date).toLocaleDateString(),
            downloads: [
                { name: 'Windows 64-bit MSI', url: `https://nodejs.org/dist/${release.version}/node-${release.version}-x64.msi` },
                { name: 'Windows 32-bit MSI', url: `https://nodejs.org/dist/${release.version}/node-${release.version}-x86.msi` }
            ],
            html_url: 'https://nodejs.org/download/'
        }));
    } catch (error) {
        console.error('❌ Error fetching Node.js versions:', error);
        return [];
    }
}

async function fetchVSCodeVersions() {
    try {
        const response = await fetch('https://update.code.visualstudio.com/api/releases/stable');
        const releases = await response.json();
        
        return releases.slice(0, 10).map((version, index) => ({
            version: version,
            date: index === 0 ? 'Latest' : 'Previous',
            downloads: [
                { name: 'Windows 64-bit User Installer', url: 'https://code.visualstudio.com/sha/download?build=stable&os=win32-x64-user' },
                { name: 'Windows 64-bit System Installer', url: 'https://code.visualstudio.com/sha/download?build=stable&os=win32-x64' }
            ],
            html_url: 'https://code.visualstudio.com/download'
        }));
    } catch (error) {
        console.error('❌ Error fetching VS Code versions:', error);
        return [];
    }
}

// Main update function
async function updateAllVersions() {
    console.log('\n🔄 Starting version update process...');
    
    const cache = loadcache();
    let updatedCount = 0;

    // Fetch from sources
    const sources = {
        'Python': { fn: fetchPythonVersions, url: 'https://www.python.org/downloads/' },
        'Node.js': { fn: fetchNodeJSVersions, url: 'https://nodejs.org/en/download/' },
        'Visual Studio Code': { fn: fetchVSCodeVersions, url: 'https://code.visualstudio.com/download' }
    };

    for (const [name, { fn, url }] of Object.entries(sources)) {
        try {
            const versions = await fn();
            const oldVersions = cache[name]?.versions || [];
            
            if (JSON.stringify(versions) !== JSON.stringify(oldVersions)) {
                cache[name] = {
                    name,
                    url,
                    source: 'official',
                    versions,
                    lastUpdated: new Date().toISOString()
                };
                updatedCount++;
                updateTracker(name, true);
                console.log(`✅ ${name} - Updated (${versions.length} versions)`);
            } else {
                console.log(`✓ ${name} - No changes`);
            }
        } catch (error) {
            console.error(`❌ ${name} - Failed:`, error.message);
            updateTracker(name, false);
        }
    }

    // Add other software entries
    const otherSoftware = [
        { name: 'Git', url: 'https://git-scm.com/download/win', source: 'website' },
        { name: '7-Zip', url: 'https://www.7-zip.org/', source: 'website' },
        { name: 'VLC Media Player', url: 'https://www.videolan.org/vlc/', source: 'website' },
        { name: 'GIMP', url: 'https://www.gimp.org/downloads/', source: 'website' },
        { name: 'Blender', url: 'https://www.blender.org/download/', source: 'website' },
        { name: 'Audacity', url: 'https://www.audacityteam.org/download/', source: 'website' },
        { name: 'OBS Studio', url: 'https://obsproject.com/download', source: 'website' },
        { name: 'LibreOffice', url: 'https://www.libreoffice.org/download/', source: 'website' },
        { name: 'Inkscape', url: 'https://inkscape.org/release/', source: 'website' },
        { name: 'Firefox', url: 'https://www.mozilla.org/firefox/new/', source: 'website' },
        { name: 'HandBrake', url: 'https://handbrake.fr/downloads.php', source: 'website' },
        { name: 'Docker Desktop', url: 'https://www.docker.com/products/docker-desktop', source: 'website' },
        { name: 'Postman', url: 'https://www.postman.com/downloads/', source: 'website' },
        { name: 'WinRAR', url: 'https://www.winrar.com/download.php', source: 'website' },
        { name: 'Notepad++', url: 'https://notepad-plus-plus.org/downloads/', source: 'website' },
        { name: 'Brave Browser', url: 'https://brave.com/download/', source: 'website' },
        { name: 'Google Chrome', url: 'https://www.google.com/chrome/', source: 'website' }
    ];

    for (const software of otherSoftware) {
        if (!cache[software.name]) {
            cache[software.name] = {
                ...software,
                versions: [],
                lastUpdated: new Date().toISOString()
            };
        }
    }

    // Save updated cache
    saveCache(cache);
    updateTracker();

    console.log(`\n✅ Update complete: ${updatedCount} software updated`);
    console.log(`📊 Total software tracked: ${Object.keys(cache).length}`);
}

// API Routes

// Get all cached versions
app.get('/api/versions', (req, res) => {
    const cache = loadcache();
    res.json({
        success: true,
        data: cache,
        timestamp: new Date().toISOString(),
        count: Object.keys(cache).length
    });
});

// Get specific software versions
app.get('/api/versions/:software', (req, res) => {
    const cache = loadcache();
    const software = Object.values(cache).find(s => 
        s.name.toLowerCase() === req.params.software.toLowerCase()
    );
    
    if (software) {
        res.json({ success: true, data: software });
    } else {
        res.status(404).json({ success: false, message: 'Software not found' });
    }
});

// Get tracker info
app.get('/api/tracker', (req, res) => {
    const tracker = getTrackerInfo();
    res.json({
        success: true,
        data: tracker
    });
});

// Manual trigger update
app.post('/api/update', async (req, res) => {
    console.log('🔄 Manual update triggered via API');
    await updateAllVersions();
    res.json({
        success: true,
        message: 'Update process started',
        tracker: getTrackerInfo()
    });
});

// Get cache stats
app.get('/api/stats', (req, res) => {
    const cache = loadcache();
    const tracker = getTrackerInfo();
    
    res.json({
        success: true,
        stats: {
            totalSoftware: Object.keys(cache).length,
            totalVersions: Object.values(cache).reduce((sum, s) => sum + (s.versions?.length || 0), 0),
            cacheSize: JSON.stringify(cache).length,
            lastUpdate: tracker?.lastUpdate,
            nextUpdate: tracker?.nextScheduledUpdate,
            totalUpdates: tracker?.totalUpdates
        }
    });
});

// Health check
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'Server is running',
        timestamp: new Date().toISOString()
    });
});

// Start server
app.listen(PORT, () => {
    console.log(`\n🚀 Server running on http://localhost:${PORT}`);
    console.log(`📊 Cache directory: ${CACHE_DIR}`);
    
    // Initialize
    initializeTracker();
    
    // Load or create initial cache
    if (!fs.existsSync(CACHE_FILE)) {
        console.log('\n📡 First run - fetching initial data...');
        updateAllVersions();
    } else {
        console.log('✅ Cache loaded from file');
    }
    
    // Background scheduler - updates every 60 minutes
    setInterval(async () => {
        console.log('\n⏰ Scheduled update triggered');
        await updateAllVersions();
    }, 60 * 60 * 1000); // 60 minutes
    
    console.log('⏱️  Background scheduler: Updates every 60 minutes');
    console.log('\n📚 Available endpoints:');
    console.log('  GET  /api/versions - Get all cached versions');
    console.log('  GET  /api/versions/:software - Get specific software');
    console.log('  GET  /api/tracker - Get update tracker info');
    console.log('  POST /api/update - Manually trigger update');
    console.log('  GET  /api/stats - Get cache statistics');
    console.log('  GET  /api/health - Health check');
    console.log('');
});

module.exports = app;
