import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '..', 'index.js');
const src = fs.readFileSync(indexPath, 'utf8');

function sliceBetween(startMarker, endMarker) {
    const start = src.indexOf(startMarker);
    assert.notEqual(start, -1, `Missing start marker: ${startMarker}`);
    const end = src.indexOf(endMarker, start);
    assert.notEqual(end, -1, `Missing end marker: ${endMarker}`);
    return src.slice(start, end);
}

test('SO_CONN_MODES, soConnFor, soConn, soModeConnOptions & soConnSummaryOf routing behavior', () => {
    const connBlock = sliceBetween(
        "const SO_CONN_MODES = ['main'",
        'function soConnIssueText(mc)'
    );
    const optionsBlock = sliceBetween(
        'function soModeConnOptions(s, profiles)',
        'function soConnUsedBy(s, name)'
    );

    const sandbox = {
        ENABLE_MODE_CONN: true,
        resolveEndpointUrl: (s) => (s && s.endpoint ? s.endpoint + '/chat/completions' : ''),
        normalizeUrl: (ep, raw) => (raw ? ep : (ep ? ep + '/chat/completions' : '')),
        getSettings: () => sandbox._settings,
        getCtx: () => ({}),
        getProfiles: () => sandbox._profiles,
        _settings: {
            mode: 'direct',
            endpoint: 'https://main.example/v1',
            apiKey: 'k-main',
            model: 'main-model',
            connPresets: [
                { name: '强模型写作', endpoint: 'https://write.example/v1', apiKey: 'k-w', model: 'claude-sonnet-4' },
                { name: '复核模型', endpoint: 'https://audit.example/v1', apiKey: 'k-a', model: 'gemini-2.5-pro' },
            ],
            modeConnSel: {},
        },
        _profiles: [
            { id: 'prof-1', name: '酒馆预设A' },
            { id: 'prof-2', name: '酒馆预设B' },
        ],
    };
    vm.createContext(sandbox);
    vm.runInContext(
        `${connBlock}\n${optionsBlock}\nthis._exports = { SO_CONN_MODES, SO_CONN_COPY, soConnSelParse, soConnModeOf, soConnFor, soConn, soConnSummaryOf, soModeConnOptions };`,
        sandbox
    );
    const { SO_CONN_MODES, SO_CONN_COPY, soConnFor, soConn, soConnSummaryOf, soModeConnOptions } = sandbox._exports;

    assert.ok(SO_CONN_MODES.includes('outline'));
    assert.ok(SO_CONN_MODES.includes('outlineAudit'));
    assert.equal(SO_CONN_COPY.rows.outline, '大纲编写');
    assert.equal(SO_CONN_COPY.rows.outlineAudit, '大纲独立复核');
    assert.equal(SO_CONN_COPY.followOutline, '跟大纲编写一样');

    // 1. Both unset -> both resolve to main
    const mcOutlineDefault = soConn('outline', sandbox._settings);
    assert.equal(mcOutlineDefault.model, 'main-model');
    assert.equal(mcOutlineDefault.chosen, false);

    const mcAuditDefault = soConn('outlineAudit', sandbox._settings);
    assert.equal(mcAuditDefault.model, 'main-model');
    assert.equal(mcAuditDefault.modeId, 'outlineAudit');

    // 2. outline set to saved preset, outlineAudit unset -> outlineAudit inherits outline!
    sandbox._settings.modeConnSel = { outline: 'saved:强模型写作' };
    const mcOutlineSaved = soConn('outline', sandbox._settings);
    assert.equal(mcOutlineSaved.model, 'claude-sonnet-4');
    assert.equal(soConnSummaryOf(mcOutlineSaved, sandbox._profiles), '强模型写作 (claude-sonnet-4)');

    const mcAuditInherited = soConn('outlineAudit', sandbox._settings);
    assert.equal(mcAuditInherited.model, 'claude-sonnet-4');
    assert.equal(mcAuditInherited.modeId, 'outlineAudit');
    assert.equal(mcAuditInherited.label, '强模型写作');

    // 3. outline set to ST profile, outlineAudit unset -> soConn fetches profiles properly!
    sandbox._settings.modeConnSel = { outline: 'profile:prof-1' };
    const mcAuditInheritedProfile = soConn('outlineAudit', sandbox._settings);
    assert.equal(mcAuditInheritedProfile.kind, 'profile');
    assert.equal(mcAuditInheritedProfile.profileId, 'prof-1');
    assert.equal(mcAuditInheritedProfile.missing, false);
    assert.equal(soConnSummaryOf(mcAuditInheritedProfile, sandbox._profiles), '配置文件：酒馆预设A');

    // 4. outlineAudit explicitly overridden -> uses its own connection
    sandbox._settings.modeConnSel = { outline: 'saved:强模型写作', outlineAudit: 'saved:复核模型' };
    const mcAuditExplicit = soConn('outlineAudit', sandbox._settings);
    assert.equal(mcAuditExplicit.model, 'gemini-2.5-pro');
    assert.equal(soConnSummaryOf(mcAuditExplicit, sandbox._profiles), '复核模型 (gemini-2.5-pro)');

    // 5. soModeConnOptions includes model names on saved connections
    const opts = soModeConnOptions(sandbox._settings, sandbox._profiles);
    const savedOpt = opts.find((o) => o.value === 'saved:强模型写作');
    assert.ok(savedOpt);
    assert.equal(savedOpt.label, '强模型写作 (claude-sonnet-4)');
    assert.equal(savedOpt.group, 'saved');
});

test('soSeedBuiltinDirectorCuratedPreset seeds non-destructively with zero write macros', () => {
    const seedBlock = sliceBetween(
        "const SO_BUILTIN_DIRECTOR_PRESET_NAME = '导演模式（二改·沙盒架构师）';",
        'function init() {'
    );
    const sandbox = {};
    vm.createContext(sandbox);
    vm.runInContext(`${seedBlock}\nthis._exports = { SO_BUILTIN_DIRECTOR_PRESET_NAME, soSeedBuiltinDirectorCuratedPreset };`, sandbox);
    const { SO_BUILTIN_DIRECTOR_PRESET_NAME, soSeedBuiltinDirectorCuratedPreset } = sandbox._exports;

    const settings = { curatedPresets: {} };
    assert.equal(soSeedBuiltinDirectorCuratedPreset(settings), true);
    const entry = settings.curatedPresets[SO_BUILTIN_DIRECTOR_PRESET_NAME];
    assert.ok(entry);
    assert.ok(Array.isArray(entry.items) && entry.items.length === 4);

    const allText = entry.items.map((x) => x.content || '').join('\n');
    assert.doesNotMatch(allText, /\{\{\s*(?:setvar|addvar|setglobalvar|addglobalvar|setlocalvar|addlocalvar)::/i);
    assert.doesNotMatch(allText, /防剧透门控|叙事重力|人设锁|脱戏|工具人|OOC/);

    // Non-destructive on second call
    entry.customMarker = 'keep-me';
    assert.equal(soSeedBuiltinDirectorCuratedPreset(settings), false);
    assert.equal(settings.curatedPresets[SO_BUILTIN_DIRECTOR_PRESET_NAME].customMarker, 'keep-me');
});

test('StoryOracleAPI.run modeId forwarding, connections API, out.connMode, LoreCodex & AutoRewrite hooks exist', () => {
    assert.match(src, /run:\s*\(messages,\s*opts\)\s*=>\s*soCallModel\(messages,\s*\{\s*\.\.\.\(opts \|\| \{\}\),\s*modeId:\s*\(opts && opts\.modeId\)\s*\?\s*opts\.modeId\s*:\s*'main'\s*\}\)/);
    assert.match(src, /connections:\s*\{[\s\S]*?listOptions\(\)[\s\S]*?getModeSelection\(modeId\)[\s\S]*?setModeSelection\(modeId,\s*value\)[\s\S]*?getResolvedSummary\(modeId\)[\s\S]*?openConnectionSettings\(focusModeId\)/);
    assert.match(src, /soHookBus\.emit\('connections-change'/);
    assert.match(src, /if \(out && typeof out === 'object' && typeof out\.connMode === 'string' && out\.connMode\)/);
    assert.match(src, /globalThis\.AutoRewriteAPI\.shouldDeferPostReply\(Number\(messageId\)\)/);
    assert.match(src, /globalThis\.AutoRewriteAPI\.shouldDeferPostReply\(Number\(id\)\)/);
    assert.match(src, /globalThis\.LoreCodexAPI\.prepareOraclePlanning\(\{\s*mode:\s*'arc',\s*arc,\s*waypoint\s*\}\)/);
    assert.match(src, /globalThis\.LoreCodexAPI\.getOracleProviderBlock\(\)/);
});
