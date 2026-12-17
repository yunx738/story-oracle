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
    assert.match(src, /lore:\s*\{[\s\S]*?listCorpora[\s\S]*?getBindingState[\s\S]*?setBindingState[\s\S]*?executeBookTool[\s\S]*?gatherForTask[\s\S]*?runWithTools/);
    assert.match(src, /soGatherLoreForTask\(/);
});

test('Active LoreCodex <lore_call> multi-hop loop works with zero LoreCodex LLM across Direct/Profile', async () => {
    const loreEngineBlock = sliceBetween(
        'const SO_LORE_ALLOWED_TOOLS = new Set([',
        'function soExposeHookApi() {'
    );

    const executedTools = [];
    const modelCalls = [];
    const statuses = [];

    const mockLoreApi = {
        getBindingState: () => ({
            enabled: true,
            activeCorpusId: 'oregairu',
            activeCorpusName: '我的青春恋爱喜剧果然有问题',
            effectiveMaxOrder: 5,
            lookaheadSteps: 2,
        }),
        listCorpora: async () => [{ id: 'oregairu', name: '我的青春恋爱喜剧果然有问题', arcCount: 12, sceneCount: 60 }],
        prepareOraclePlanning: async () => ({
            corpusId: 'oregairu',
            corpusName: '我的青春恋爱喜剧果然有问题',
            orchestrationBlockText: '=== 原著进度与作者风格 ===\n当前已解锁至第5章；保持第一人称自嘲与言外之意。',
        }),
        executeBookTool: async (tool, args, opts) => {
            executedTools.push({ tool, args, opts });
            if (tool === 'lore_get_overview') {
                return { ok: true, corpusName: '我的青春恋爱喜剧果然有问题', text: '全书目录：第1~5章已解锁；第6~7章仅防冲突摘要。' };
            }
            if (tool === 'lore_grep') {
                return { ok: true, text: '命中节点 s_04（order=4）：侍奉部下午买罐装咖啡的对话。' };
            }
            if (tool === 'lore_read_scene') {
                return { ok: true, text: '【原文 s_04】“MAX咖啡太甜了。”雪之下把茶杯放回托盘。' };
            }
            return { ok: true, text: '' };
        },
    };

    let hopIdx = 0;
    const sandbox = {
        console,
        window: { parent: { LoreCodexAPI: mockLoreApi } },
        soCallModel: async (messages, opts) => {
            modelCalls.push({ modeId: opts.modeId, stream: opts.stream, msgCount: messages.length, messages });
            if (opts.stream === false) {
                hopIdx++;
                if (hopIdx === 1) {
                    return '<lore_call>{"tool":"lore_grep","args":{"query":"MAX咖啡","limit":4}}</lore_call>';
                }
                if (hopIdx === 2) {
                    return '<lore_call>```json\n{"tool":"lore_read_scene","args":{"node_id":"s_04"}}\n```</lore_call>';
                }
                return '<lore_done>已读到第4章原著原文，依据充分。</lore_done>';
            }
            return '最终大纲或回答正文';
        },
    };
    vm.createContext(sandbox);
    vm.runInContext(
        `${loreEngineBlock}\nthis._exports = { getLoreCodexAPI, soParseLoreCalls, soGatherLoreForTask, soRunWithLoreTools };`,
        sandbox
    );
    const { getLoreCodexAPI, soParseLoreCalls, soGatherLoreForTask, soRunWithLoreTools } = sandbox._exports;

    // Cross-window parent lookup
    assert.equal(getLoreCodexAPI(), mockLoreApi);

    // Parser handles plain, fenced JSON, ignores unknown tools
    const parsed = soParseLoreCalls(
        '<lore_call>{"tool":"lore_grep","args":{"query":"雪之下"}}</lore_call>'
        + '<lore_call>{"tool":"unknown_tool","args":{}}</lore_call>'
        + '<lore_call>```json\n{"tool":"lore_read_scene","node_id":"s_04"}\n```</lore_call>'
    );
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].tool, 'lore_grep');
    assert.equal(parsed[1].tool, 'lore_read_scene');
    assert.equal(parsed[1].args.node_id, 's_04');

    // Full multi-hop runWithTools using modeId: 'outline'
    const result = await soRunWithLoreTools(
        [
            { role: 'system', content: '你是大纲编写助手。' },
            { role: 'user', content: '帮我接着侍奉部喝茶那段写下一章大纲' },
        ],
        {
            modeId: 'outline',
            stream: true,
            withMeta: true,
            onStatus: (s) => statuses.push(s),
        }
    );

    assert.equal(result.text, '最终大纲或回答正文');
    assert.equal(result.lore.ok, true);
    assert.equal(result.lore.bound, true);
    assert.equal(result.lore.trace.length, 2);
    assert.equal(result.lore.trace[0].tool, 'lore_grep');
    assert.equal(result.lore.trace[1].tool, 'lore_read_scene');
    assert.match(result.lore.contextBlock, /MAX咖啡太甜了/);
    assert.ok(statuses.some((s) => s.includes('我的青春恋爱喜剧果然有问题')));

    // Every model call used Story Oracle's 'outline' modeId!
    assert.ok(modelCalls.length >= 4);
    for (const c of modelCalls) assert.equal(c.modeId, 'outline');

    // Final model call received the actively gathered original scene in system context
    const finalCall = modelCalls.at(-1);
    assert.match(finalCall.messages[0].content, /故事神谕主动查阅的原著依据/);
    assert.match(finalCall.messages[0].content, /MAX咖啡太甜了/);
    assert.match(src, /包括后续原著章节原文，供核对伏笔细节/);
    assert.doesNotMatch(src, /未到当前进度的后续章节会被拦截/);
});
