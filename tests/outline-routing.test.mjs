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
    assert.match(src, /ar\.shouldDeferPostReply\(idx\)/);
    assert.match(src, /const ar = globalThis\.AutoRewriteAPI;[\s\S]*?typeof ar\.subscribe !== 'function'/);
    assert.match(src, /lore:\s*\{[\s\S]*?listCorpora[\s\S]*?getBindingState[\s\S]*?setBindingState[\s\S]*?askLibrarian[\s\S]*?runDirectorWithLibrarian/);
    assert.match(src, /gatherForTask: \(opts\) => soGatherLoreViaLibrarian\(opts\)/);
    assert.match(src, /rspec\.onSend\(userText,\s*getCtx\(\),\s*window\.StoryOracleAPI,\s*soSendHooks\)/);
    assert.match(src, /onStreamPreview:\s*\(txt\)\s*=>/);
    assert.match(src, /if \(replyCtl && replyCtl\.signal\.aborted\)\s*\{\s*soAbortEarlyBubble\(\);\s*return;\s*\}/);
});

test('Native ReAct <lore_call> (#53): 0-LLM catalog injection, model-driven lookup, live progress, abort-aware', () => {
    // generateReply no longer runs a blind pre-call before the model; it only injects 0-LLM metadata + guide
    assert.doesNotMatch(src, /const loreRes = await soGatherLoreForTask\(\{\s*taskText: lastUserText/);
    assert.match(src, /soActiveLoreParts = await soBuildLoreReActPartsAsync\(\)/);
    // transmit is a re-runnable function wrapped by a bounded ReAct loop (max 2 tool rounds, incl. liveOwner)
    assert.match(src, /const soTransmitOnce = async \(\) => \{/);
    assert.match(src, /const soSendOneRound = async \(\) => \{/);
    assert.match(src, /while \(reactOk && reactHop < SO_LORE_MAX_ROUNDS && !replySig\.aborted\)/);
    assert.match(src, /soParseLoreCalls\(finalText, reactCfg\)/);
    assert.match(src, /await soRunLoreCalls\(reactCalls,/);
    assert.match(src, /lc\.askLibrarian\(\{\s*role: g\.role,[\s\S]*?onProgress:[\s\S]*?signal,/);
    assert.match(src, /messages\.push\(\{ role: 'assistant', content: finalText \}\)/);
    assert.match(src, /【LoreCodex 检索返回结果】/);

    const block = sliceBetween('const SO_LORE_DIRECTOR_GUIDE = [', 'function soExposeHookApi() {');
    const sandbox = {
        console,
        window: {
            parent: {
                LoreCodexAPI: {
                    askLibrarian: async () => ({ ok: true }),
                    getPlanningMetadata: () => ({
                        corpusName: '测试书',
                        temporalGate: { orderLabel: '第3章' },
                        authorStyle: { proseDigestText: '第一人称自嘲' },
                        bookOverviewText: '第1卷：入学篇；第2卷：文化祭篇',
                    }),
                },
            },
        },
        soCallModel: async () => '',
    };
    vm.createContext(sandbox);
    vm.runInContext(`${block}\nthis._exports = { soBuildLoreReActSystemBlock, soParseLoreQueries, soLoreProgressText };`, sandbox);
    const { soBuildLoreReActSystemBlock, soParseLoreQueries, soLoreProgressText } = sandbox._exports;

    const sys = soBuildLoreReActSystemBlock();
    assert.match(sys, /全书卷幕目录/);
    assert.match(sys, /第2卷：文化祭篇/);
    assert.match(sys, /第一人称自嘲/);
    assert.match(sys, /<lore_call>/);
    // greeting: model answers directly -> no queries parsed -> 0 LoreCodex calls
    assert.deepEqual([...soParseLoreQueries('你好！')], []);
    assert.deepEqual([...soParseLoreQueries('<lore_call>{"queries":["第3章雪之下态度","文化祭后续伏笔"]}</lore_call>')], ['第3章雪之下态度', '文化祭后续伏笔']);
    assert.equal(soLoreProgressText({ summary: '展开篇章' }), '展开篇章');
    assert.equal(soLoreProgressText('精读原文'), '精读原文');
});

test('Call-frequency guard (#46): 0 extra pre-calls, max 1 askLibrarian call, 0 calls on short chat greetings', async () => {
    const loreEngineBlock = sliceBetween(
        'const SO_LORE_DIRECTOR_GUIDE = [',
        'function soExposeHookApi() {'
    );

    const librarianCalls = [];
    const modelCalls = [];
    const statuses = [];

    const mockLoreApi = {
        getBindingState: () => ({
            enabled: true,
            activeCorpusId: 'oregairu',
            activeCorpusName: '我的青春恋爱喜剧果然有问题',
            effectiveMaxOrder: 5,
        }),
        getPlanningMetadata: () => ({
            enabled: true,
            corpusId: 'oregairu',
            corpusName: '我的青春恋爱喜剧果然有问题',
            temporalGate: { orderLabel: '第5章' },
            authorStyle: { workTitle: '我的青春恋爱喜剧果然有问题', proseDigestText: '第一人称自嘲与言外之意' },
        }),
        listCorpora: async () => [{ id: 'oregairu', name: '我的青春恋爱喜剧果然有问题', arcCount: 12, sceneCount: 60 }],
        askLibrarian: async (req) => {
            librarianCalls.push(req);
            return {
                ok: true,
                corpusId: 'oregairu',
                corpusName: '我的青春恋爱喜剧果然有问题',
                engineUsed: '司书模型检索',
                authorStyle: { workTitle: '我的青春恋爱喜剧果然有问题', proseDigestText: '第一人称自嘲与言外之意' },
                results: [
                    {
                        query: req.queries[0],
                        guide: '第4章日常细节与第9章后续伏笔核对完成。',
                        scenes: [
                            {
                                node_id: 's_04',
                                order: 4,
                                timelineLabel: '[第 4 章 · 当前及过往进度]',
                                arc_title: '侍奉部日常',
                                title: '罐装咖啡',
                                text: '“MAX咖啡太甜了。”雪之下把茶杯放回托盘。',
                            },
                            {
                                node_id: 's_09',
                                order: 9,
                                timelineLabel: '[第 9 章 · 后续原著章节（供核对伏笔与防止前后冲突，勿在本章提前上演）]',
                                arc_title: '修学旅行后',
                                title: '未说破的心意',
                                text: '后续原文伏笔：两人仍维持表面平静，未提前挑明心意。',
                            },
                        ],
                    },
                ],
                formattedEvidenceText:
                    '[第 4 章 · 当前及过往进度] “MAX咖啡太甜了。”雪之下把茶杯放回托盘。\n'
                    + '[第 9 章 · 后续原著章节（供核对伏笔与防止前后冲突，勿在本章提前上演）] 后续原文伏笔：两人仍维持表面平静，未提前挑明心意。',
            };
        },
    };

    const sandbox = {
        console,
        window: { parent: { LoreCodexAPI: mockLoreApi } },
        soCallModel: async (messages, opts) => {
            modelCalls.push({ modeId: opts.modeId, stream: opts.stream, messages });
            return '最终大纲或导演回答正文';
        },
    };
    vm.createContext(sandbox);
    vm.runInContext(
        `${loreEngineBlock}\nthis._exports = { getLoreCodexAPI, soParseLoreQueries, soIsSubstantialPlotQuery, soGatherLoreViaLibrarian, soRunDirectorWithLibrarian };`,
        sandbox
    );
    const { getLoreCodexAPI, soParseLoreQueries, soIsSubstantialPlotQuery, soGatherLoreViaLibrarian, soRunDirectorWithLibrarian } = sandbox._exports;

    assert.equal(getLoreCodexAPI(), mockLoreApi);
    assert.equal(soIsSubstantialPlotQuery('你好'), false);
    assert.equal(soIsSubstantialPlotQuery('继续'), false);
    assert.equal(soIsSubstantialPlotQuery('帮我接着侍奉部喝茶那段写下一章大纲'), true);

    // 1. Short greeting in normal chat -> 0 askLibrarian calls, 0 soCallModel pre-calls, free 0-LLM metadata injected!
    const chatGreeting = await soGatherLoreViaLibrarian({
        taskText: '你好呀',
        modeId: 'main',
        planMode: 'chat',
    });
    assert.equal(librarianCalls.length, 0);
    assert.equal(modelCalls.length, 0);
    assert.equal(chatGreeting.engineUsed, 'metadata-only');
    assert.match(chatGreeting.contextBlock, /第一人称自嘲与言外之意/);

    // 2. Default outline / advisor run -> STRICTLY 0 extra soCallModel pre-calls, 1 askLibrarian call (single combined query), 1 final soCallModel call!
    const result = await soRunDirectorWithLibrarian(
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

    assert.equal(result.text, '最终大纲或导演回答正文');
    assert.equal(librarianCalls.length, 1);
    assert.equal(librarianCalls[0].queries.length, 1);
    assert.equal(modelCalls.length, 1);
    assert.equal(modelCalls[0].modeId, 'outline');
    assert.equal(result.lore.matchedSceneCount, 2);
    assert.match(modelCalls[0].messages[0].content, /MAX咖啡太甜了/);
    assert.match(modelCalls[0].messages[0].content, /后续原文伏笔/);
    assert.ok(statuses.some((s) => s.includes('LoreCodex 检索模型')));

    // Parser still handles <lore_call> JSON queries + <lore_query> fallback
    const parsed = soParseLoreQueries(
        '<lore_call>```json\n{"queries":["雪之下当前态度","后续文化祭伏笔"]}\n```</lore_call>'
        + '<lore_query>比企谷自嘲习惯</lore_query>'
    );
    assert.deepEqual([...parsed], ['雪之下当前态度', '后续文化祭伏笔', '比企谷自嘲习惯']);
});


function makeLoreSandbox(opts) {
    const block = sliceBetween('const SO_LORE_DIRECTOR_GUIDE = [', 'function soExposeHookApi() {');
    const calls = { ask: [], meta: [] };
    const lore = {
        getBindingState: () => ({ activeCorpusId: 'canon1', effectiveMaxOrder: 5 }),
        getPlanningMetadata: (req) => {
            calls.meta.push(req);
            return {
                corpusId: 'canon1',
                corpusName: '原作书',
                canonEnabled: req.enableCanon !== false,
                temporalGate: { orderLabel: '第5章' },
                authorStyle: { proseDigestText: '第一人称自嘲' },
                bookOverviewText: '第1卷：入学篇',
                inspirations: req.enableInspiration
                    ? [{ corpusId: 'ins1', corpusName: '名作甲', overviewText: '三幕结构', craftNotes: '先抑后扬，悬念层层叠加' }]
                    : [],
            };
        },
        askLibrarian: async (req) => {
            calls.ask.push(req);
            if (typeof req.onProgress === 'function') req.onProgress({ stage: 'rerank', summary: '精排候选', query: req.queries[0] });
            return { ok: true, formattedEvidenceText: '证据:' + req.role + ':' + req.queries[0] };
        },
    };
    const sandbox = {
        console,
        window: { parent: { LoreCodexAPI: lore, StoryOracleOutlineAPI: { getLoreModes: () => opts.modes } } },
        soCallModel: async () => '',
    };
    vm.createContext(sandbox);
    vm.runInContext(block + '\nthis._e = { getLoreModeConfig, soParseLoreCalls, soBuildLoreReActSystemBlock, soRunLoreCalls, soLoreProgressText };', sandbox);
    return { e: sandbox._e, calls };
}

test('Dual-role <lore_call> (#61): canon + inspiration toggles, role-aware parse, dispatch, no jargon', async () => {
    // both OFF -> inject nothing, ReAct fully disabled
    {
        const { e, calls } = makeLoreSandbox({ modes: { enableCanonLookup: false, enableInspirationLookup: false } });
        assert.equal(e.soBuildLoreReActSystemBlock(), '');
        assert.equal(calls.meta.length, 0);
        assert.equal(e.soParseLoreCalls('<lore_call>{"queries":["x"]}</lore_call>', e.getLoreModeConfig()).length, 0);
    }
    // default (no StoryOracleOutlineAPI) -> canon only
    {
        const { e } = makeLoreSandbox({ modes: undefined });
        const cfg = e.getLoreModeConfig();
        assert.equal(cfg.enableCanonLookup, true);
        assert.equal(cfg.enableInspirationLookup, false);
    }
    // canon ON, inspiration ON: both TOC + inspiration craft notes injected, guide explains NOT to copy
    const { e, calls } = makeLoreSandbox({ modes: { enableCanonLookup: true, enableInspirationLookup: true, inspirationCorpusIds: ['ins1'] } });
    const sys = e.soBuildLoreReActSystemBlock();
    assert.deepEqual(JSON.parse(JSON.stringify(calls.meta[0])), { enableCanon: true, enableInspiration: true, inspirationCorpusIds: ['ins1'] });
    assert.match(sys, /全书卷幕目录/);
    assert.match(sys, /灵感参考小说/);
    assert.match(sys, /先抑后扬，悬念层层叠加/);
    assert.match(sys, /严禁照抄原书的人名、世界观设定或具体桥段/);
    assert.match(sys, /"role":"inspiration"/);
    assert.match(sys, /"role":"canon"/);
    assert.doesNotMatch(sys, /防剧透门控|叙事重力|人设锁|OOC|ReAct/);

    // inspiration only: canon part absent, canon calls ignored
    {
        const r = makeLoreSandbox({ modes: { enableCanonLookup: false, enableInspirationLookup: true, inspirationCorpusIds: ['ins1'] } });
        const s2 = r.e.soBuildLoreReActSystemBlock();
        assert.doesNotMatch(s2, /全书卷幕目录/);
        assert.match(s2, /名作甲/);
        const cfg2 = r.e.getLoreModeConfig();
        assert.equal(r.e.soParseLoreCalls('<lore_call>{"role":"canon","queries":["a"]}</lore_call>', cfg2).length, 0);
        // role-less defaults to inspiration when canon OFF
        const rl = r.e.soParseLoreCalls('<lore_call>{"queries":["a"]}</lore_call>', cfg2);
        assert.equal(rl.length, 1);
        assert.equal(rl[0].role, 'inspiration');
    }

    // multiple tags in the same turn, role + corpusId parsing, backward-compatible role-less -> canon
    const cfg = e.getLoreModeConfig();
    const parsed = e.soParseLoreCalls(
        '<lore_call>{"role":"canon","queries":["雪之下态度"]}</lore_call>'
        + '<lore_call>{"role":"inspiration","corpusId":"ins1","queries":["悬念铺垫手法"]}</lore_call>'
        + '<lore_call>{"queries":["无角色默认"]}</lore_call>', cfg);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].role, 'canon');
    assert.equal(parsed[1].role, 'inspiration');
    assert.equal(parsed[1].corpusId, 'ins1');
    assert.equal(parsed[2].role, 'canon');

    // dispatch: grouped per (role, corpus), capped, role + corpus forwarded, onProgress object -> readable text (no [object Object])
    const seen = [];
    const evidence = await e.soRunLoreCalls(parsed, { cfg, purpose: 'chat', onProgress: (t) => seen.push(t) });
    assert.equal(calls.ask.length, 2);
    assert.equal(calls.ask[0].role, 'canon');
    assert.equal(calls.ask[0].queries.length, 1);
    assert.equal(calls.ask[1].role, 'inspiration');
    assert.equal(calls.ask[1].corpusId, 'ins1');
    assert.deepEqual(JSON.parse(JSON.stringify(calls.ask[1].inspirationCorpusIds)), ['ins1']);
    assert.match(evidence, /原作检索结果/);
    assert.match(evidence, /灵感参考小说检索结果/);
    assert.ok(seen.some((t) => t.includes('精排候选')));
    assert.ok(!seen.some((t) => t.includes('[object Object]')));
    assert.equal(e.soLoreProgressText({ query: 'q' }), 'q');
});

test('Audit fixes (#61): early-bubble cleanup, AutoRewrite re-run, onProgress objects, no stray tags', () => {
    // outer finally can see hoisted variables and cleans up an early bubble when main try never started
    assert.match(src, /let soMainTryEntered = false;[\s\S]*?let liveTok = null;/);
    assert.match(src, /if \(assistantEl && !soMainTryEntered\)/);
    assert.match(src, /soMainTryEntered = true;\s*try \{/);
    // plugin that already handled lore can opt out of the native loop
    assert.match(src, /out\.loreReact === false\) soLoreReactOff = true/);
    // deferral re-runs once after Auto-Rewrite settles instead of silently dropping post-reply work
    assert.match(src, /function soDeferToAutoRewrite\(kind, id, type, rerun\)/);
    assert.match(src, /soDeferToAutoRewrite\('post', messageId, type, \(\) => maybePostReply\(messageId, type\)\)/);
    assert.match(src, /soDeferToAutoRewrite\('nbeat', id, type, \(\) => nbeatOnMessageReceived\(id, type\)\)/);
    // arc compiler no longer does a blind pre-call, it runs the same in-flight tool use
    assert.doesNotMatch(src, /soGatherLoreForTask\(\{\s*taskText: '弧线贯穿线/);
    assert.match(src, /soRunLoreCalls\(calls, \{ cfg: loreCfg, purpose: 'arc' \}\)/);
    // librarian helper no longer stringifies progress objects
    assert.doesNotMatch(src, /onStatus\('📚 LoreCodex 检索中：' \+ String\(msg \|\| ''\)\)/);
});

test('LoreCodex-first priority, async metadata Promise resolution, and 2-calls-per-turn (#11/#15/#16)', async () => {
    const block = sliceBetween('const SO_LORE_DIRECTOR_GUIDE = [', 'function soExposeHookApi() {');
    const calls = { ask: [], meta: [] };
    let abortOnFirst = false;
    const ctl = new AbortController();
    const lore = {
        apiVersion: 2,
        capabilities: { maxCallsPerTurn: 2, supportsParallelCalls: true, supportsDualRole: true, supportsInspiration: true, supportsCallIndex: true },
        getBindingState: () => ({ activeCorpusId: 'canon1', effectiveMaxOrder: 7 }),
        getPlanningMetadata: async (req) => {
            calls.meta.push(req);
            return {
                corpusId: 'canon1',
                corpusName: '异步原作书',
                canonEnabled: req.enableCanon !== false,
                temporalGate: { orderLabel: '第7章' },
                authorStyle: { proseDigestText: '克制留白与潜台词' },
                bookOverviewText: '第1卷：相识；第2卷：决裂；第3卷：重逢',
                inspirations: req.enableInspiration
                    ? [
                        { corpusId: 'ins1', corpusName: '灵感甲', overviewText: '悬疑三幕', craftNotes: '双线交叉推进' },
                        { corpusId: 'ins2', corpusName: '灵感乙', overviewText: '群像群戏', craftNotes: '视角切换制造反差' },
                    ]
                    : [],
            };
        },
        askLibrarian: async (req) => {
            calls.ask.push(req);
            if (typeof req.onProgress === 'function') req.onProgress({ summary: '检索第' + req.callIndex + '项' });
            if (abortOnFirst && req.callIndex === 1) ctl.abort();
            return { ok: true, formattedEvidenceText: '证据[' + req.callIndex + '/' + req.callTotal + ']:' + req.role + ':' + (req.corpusId || 'canon') + ':' + req.queries[0] };
        },
    };
    const sandbox = {
        console,
        window: {
            parent: {
                LoreCodexAPI: lore,
                StoryOracleOutlineAPI: { getLoreModes: () => ({ enableCanonLookup: true, enableInspirationLookup: true, inspirationCorpusIds: ['ins1', 'ins2'] }) },
            },
        },
        soCallModel: async () => '',
    };
    vm.createContext(sandbox);
    vm.runInContext(
        `${block}\nthis._e = { SO_LORE_MAX_CALLS_PER_TURN, SO_LORE_MAX_ROUNDS, getLoreModeConfig, soBuildLoreReActSystemBlock, soBuildLoreReActPartsAsync, soBuildLoreReActSystemBlockAsync, soBuildLoreRound0Reminder, soParseLoreCalls, soPlanLoreCalls, soRunLoreCalls, soStripLoreTags };`,
        sandbox
    );
    const e = sandbox._e;
    const cfg = e.getLoreModeConfig();

    assert.equal(e.SO_LORE_MAX_CALLS_PER_TURN, 2);
    assert.equal(e.SO_LORE_MAX_ROUNDS, 2);

    // 1. Sync wrapper drops async Promise (legacy contract), while async builder resolves full TOC + style + inspirations!
    const syncText = e.soBuildLoreReActSystemBlock(cfg);
    assert.doesNotMatch(syncText, /第2卷：决裂/);
    const parts = await e.soBuildLoreReActPartsAsync(cfg);
    assert.match(parts.block, /异步原作书/);
    assert.match(parts.block, /第2卷：决裂/);
    assert.match(parts.block, /仅章节标题索引，非原著正文/);
    assert.match(parts.block, /强制优先查书原则/);
    assert.match(parts.block, /克制留白与潜台词/);
    assert.match(parts.block, /灵感甲/);
    assert.match(parts.block, /灵感乙/);
    assert.match(parts.block, /同轮双查原作/);
    assert.match(parts.block, /防跳时间漏大事/);
    assert.match(parts.block, /紧邻的后续连续章节/);
    assert.match(parts.block, /规划边界提醒（不限定情节数量与形式）/);
    assert.match(parts.block, /自由发挥[\s\S]*?把前后节点之间具体可以发生的情节推进与互动空间写清楚/);
    assert.match(parts.round0Reminder, /第 0 轮查书优先提醒/);
    assert.match(parts.round0Reminder, /禁止提前输出最终回复或 <StoryPlan>\/<StorySequence>\/<ArcBeat>\/<plot_outline>\/<pre>/);
    assert.doesNotMatch(parts.block + '\n' + parts.round0Reminder, /防剧透门控|叙事重力|人设锁|OOC|ReAct|日常小事|差事|家务|习惯摩擦|借还物品|放学绕路|随身小物|何时何地|1～2\s*个场景|2～3\s*件|少量核心/);
    assert.match(src, /构思边界提醒（不限定情节数量与形式[\s\S]*?可以做什么[\s\S]*?不能做什么/);
    assert.match(src, /（构思边界提醒，不限定数量与形式）[\s\S]*?自由发挥/);
    assert.equal(await e.soBuildLoreReActSystemBlockAsync(cfg), parts.block);

    // 2. Two separate canon <lore_call> blocks execute as 2 SEPARATE askLibrarian calls (NOT collapsed!)
    calls.ask.length = 0;
    const progress1 = [];
    const dualCanon = e.soParseLoreCalls(
        '<lore_call>{"role":"canon","queries":["第7章当前场景与言行"]}</lore_call>'
        + '<lore_call>{"role":"canon","queries":["第12章后续伏笔与冲突红线"]}</lore_call>',
        cfg
    );
    assert.equal(dualCanon.length, 2);
    const ev1 = await e.soRunLoreCalls(dualCanon, { cfg, purpose: 'chat', onProgress: (t) => progress1.push(t) });
    assert.equal(calls.ask.length, 2);
    assert.equal(calls.ask[0].role, 'canon');
    assert.equal(calls.ask[0].queries[0], '第7章当前场景与言行');
    assert.equal(calls.ask[0].callIndex, 1);
    assert.equal(calls.ask[0].callTotal, 2);
    assert.equal(calls.ask[0].currentOrder, 7);
    assert.equal(calls.ask[1].role, 'canon');
    assert.equal(calls.ask[1].queries[0], '第12章后续伏笔与冲突红线');
    assert.equal(calls.ask[1].callIndex, 2);
    assert.equal(calls.ask[1].callTotal, 2);
    assert.ok(progress1.some((p) => p.includes('[1/2]')));
    assert.ok(progress1.some((p) => p.includes('[2/2]')));
    assert.match(ev1, /【原作检索结果 1\/2（第7章当前场景与言行）】/);
    assert.match(ev1, /【原作检索结果 2\/2（第12章后续伏笔与冲突红线）】/);

    // 3. Two distinct inspiration corpora execute as 2 separate calls (including corpus_id & string queries)
    calls.ask.length = 0;
    const dualIns = e.soParseLoreCalls(
        '<lore_call>{"role":"灵感","corpus_id":"ins1","queries":"悬念切入法"}</lore_call>'
        + '<lore_call>{"role":"inspiration","corpusId":"ins2","queries":["群像转折法"]}</lore_call>',
        cfg
    );
    assert.equal(dualIns.length, 2);
    await e.soRunLoreCalls(dualIns, { cfg, purpose: 'advisor' });
    assert.equal(calls.ask.length, 2);
    assert.equal(calls.ask[0].corpusId, 'ins1');
    assert.equal(calls.ask[1].corpusId, 'ins2');

    // 4. Single <lore_call> with 2 queries stays 1 askLibrarian call (unified #15/#16 contract)
    calls.ask.length = 0;
    const singleMulti = e.soParseLoreCalls('<lore_call>{"role":"canon","queries":["问题A","问题B"]}</lore_call>', cfg);
    assert.equal(singleMulti.length, 1);
    await e.soRunLoreCalls(singleMulti, { cfg, purpose: 'chat' });
    assert.equal(calls.ask.length, 1);
    assert.equal(calls.ask[0].callIndex, 1);
    assert.equal(calls.ask[0].callTotal, 1);
    assert.equal(calls.ask[0].queries[0], '问题A；问题B');

    // 5. >2 <lore_call> blocks merge excess into matching slot (never silently dropped)
    const planned3 = e.soPlanLoreCalls([
        { role: 'canon', corpusId: '', queries: ['甲'] },
        { role: 'inspiration', corpusId: 'ins1', queries: ['乙'] },
        { role: 'canon', corpusId: '', queries: ['丙'] },
    ], 2);
    assert.equal(planned3.length, 2);
    assert.deepEqual([...planned3[0].queries], ['甲', '丙']);
    assert.deepEqual([...planned3[1].queries], ['乙']);

    // 6. AbortSignal after call 1 cancels before starting call 2
    calls.ask.length = 0;
    abortOnFirst = true;
    await e.soRunLoreCalls(dualCanon, { cfg, purpose: 'chat', signal: ctl.signal });
    assert.equal(calls.ask.length, 1);

    // 7. soStripLoreTags strips <lore_call>, <lore_query>, and <lore_done>
    assert.equal(
        e.soStripLoreTags('<lore_call>{"queries":["x"]}</lore_call>\n正文\n<lore_query>y</lore_query><lore_done>ok</lore_done>'),
        '正文'
    );

    // 8. Source wiring checks: liveOwner ReAct loop, Round-0 reminder backup/restore, callCompiler async, API exports
    assert.match(src, /getMetadataBlockAsync:\s*\(cfgIn\)\s*=>\s*soBuildLoreReActSystemBlockAsync\(cfgIn\)/);
    assert.match(src, /buildRound0PriorityReminder:\s*\(flags\)\s*=>\s*soBuildLoreRound0Reminder\(flags\)/);
    assert.match(src, /stripLoreTags:\s*\(text\)\s*=>\s*soStripLoreTags\(text\)/);
    assert.match(src, /maxCallsPerTurn:\s*SO_LORE_MAX_CALLS_PER_TURN/);
    assert.match(src, /planCalls:\s*\(calls,\s*maxCalls\)\s*=>\s*soPlanLoreCalls\(calls,\s*maxCalls\)/);
    assert.match(src, /loreParts = await soBuildLoreReActPartsAsync\(loreCfg\)/);
    assert.match(src, /if \(soRound0UserBackup\) \{\s*messages\[soRound0UserBackup\.index\] = soRound0UserBackup\.msg;/);
    assert.match(src, /if \(liveOwner\) \{\s*liveJob\.kbText = \[soLiveBaseKb, soActiveLoreParts\.metaBlock\]/);
});
