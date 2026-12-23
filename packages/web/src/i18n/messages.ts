import type { Locale } from '@proxybro/core';

export interface AppMessages {
  readonly appName: string;
  readonly connected: string;
  readonly previewMode: string;
  readonly reconnect: string;
  readonly filterPlaceholder: string;
  readonly copyLink: string;
  readonly copiedLink: string;
  readonly rulesAndSettings: string;
  readonly languageLabel: string;
  readonly themeToggle: string;
  readonly showArchived: string;
  readonly paneSidebar: string;
  readonly paneTraffic: string;
  readonly paneInspector: string;
  readonly paneAiChat: string;
  readonly sectionClients: string;
  readonly sectionHosts: string;
  readonly sectionStreams: string;
  readonly sectionMocks: string;
  readonly sectionHeaders: string;
  readonly sectionStreamRules: string;
  readonly allClients: string;
  readonly allHosts: string;
  readonly clearFilters: string;
  readonly timelineTitle: string;
  readonly timelineClearRange: string;
  readonly colStatus: string;
  readonly colMethod: string;
  readonly colUrl: string;
  readonly colClient: string;
  readonly colChanges: string;
  readonly colTime: string;
  readonly emptyTrafficTitle: string;
  readonly emptyTrafficHint: string;
  readonly selectRecordHint: string;
  readonly tabOverview: string;
  readonly tabHeaders: string;
  readonly tabBody: string;
  readonly tabStream: string;
  readonly tabMutations: string;
  readonly actionMockFromResponse: string;
  readonly actionResend: string;
  readonly actionArchive: string;
  readonly actionUnarchive: string;
  readonly actionDelete: string;
  readonly revealSecret: string;
  readonly hideSecret: string;
  readonly requestHeaders: string;
  readonly responseHeaders: string;
  readonly requestBody: string;
  readonly responseBody: string;
  readonly bodyDecodedProtobuf: string;
  readonly bodyDecodedBase64: string;
  readonly bodyRaw: string;
  readonly timingWaiting: string;
  readonly timingDownloading: string;
  readonly timingTotal: string;
  readonly noMutations: string;
  readonly noBody: string;
  readonly streamInjectPlaceholder: string;
  readonly streamSendToClient: string;
  readonly streamSendToServer: string;
  readonly streamCloseReset: string;
  readonly streamCloseWs: string;
  readonly dialogRulesTitle: string;
  readonly dialogRulesDesc: string;
  readonly tabMocks: string;
  readonly tabHeaderRules: string;
  readonly tabStreamRules: string;
  readonly tabSecurity: string;
  readonly tabSettings: string;
  readonly addMock: string;
  readonly addHeaderRule: string;
  readonly addStreamRule: string;
  readonly fieldName: string;
  readonly fieldMethod: string;
  readonly fieldPattern: string;
  readonly fieldAction: string;
  readonly fieldStatus: string;
  readonly fieldBody: string;
  readonly fieldDelay: string;
  readonly fieldForwardTo: string;
  readonly fieldClients: string;
  readonly fieldHeaderName: string;
  readonly fieldHeaderValue: string;
  readonly fieldOperation: string;
  readonly fieldMatch: string;
  readonly fieldReplacement: string;
  readonly save: string;
  readonly cancel: string;
  readonly hits: string;
  readonly proxyUrlLabel: string;
  readonly apiKeyLabel: string;
  readonly apiKeyMemoryHint: string;
  readonly caDownload: string;
  readonly networkProfileLabel: string;
  readonly networkProfileNone: string;
  readonly validationErrorPrefix: string;
  // AI Chat
  readonly chatTitle: string;
  readonly chatSessionMarker: string;
  readonly chatWelcome: string;
  readonly chatYou: string;
  readonly chatAssistant: string;
  readonly chatPlaceholder: string;
  readonly chatSend: string;
  readonly chatQuickFailures: string;
  readonly chatQuickSlowest: string;
  readonly chatQuickChanges: string;
  readonly chatQuickMocks: string;
  readonly chatMcpReply: string;
  readonly chatAddMcpCta: string;
  readonly chatViewFocused: string;
  readonly chatSelectRecordFirst: string;
  readonly chatMockCreated: string;
  readonly chatMatchesSuffix: string;
  // Mutual Passkey & Security
  readonly pairRemoteButton: string;
  readonly hostPairTitle: string;
  readonly hostPairDesc: string;
  readonly hostPairApprovePasskey: string;
  readonly hostPairApprove: string;
  readonly remotePairTitle: string;
  readonly remotePairDesc: string;
  readonly remotePairStart: string;
  readonly remotePairVerifyClient: string;
  readonly pairDeviceLabel: string;
  readonly pairCodeLabel: string;
  readonly pairHostStatus: string;
  readonly pairClientStatus: string;
  readonly pairVerified: string;
  readonly pairWaiting: string;
  readonly pairReject: string;
  readonly writePasskeyTitle: string;
  readonly writePasskeyDesc: string;
  readonly writePasskeyConfirm: string;
  readonly securityLoopbackOnlyBanner: string;
  readonly securityRequireRemoteAuth: string;
  readonly securityRequireMutualPasskey: string;
  readonly securityRequireWritePasskey: string;
  readonly securityWriteGraceSeconds: string;
  readonly securitySessionTtlMinutes: string;
  readonly securityPairedSessions: string;
  readonly securityNoSessions: string;
  readonly securityRevoke: string;
}

export const MESSAGES: Record<Locale, AppMessages> = {
  'zh-TW': {
    appName: 'proxybro',
    connected: '已連線',
    previewMode: '離線預覽',
    reconnect: '連線本機代理',
    filterPlaceholder: '篩選條件：詞彙、*、-排除、body:關鍵字（按 / 聚焦）',
    copyLink: '複製連結',
    copiedLink: '已複製',
    rulesAndSettings: '規則與設定',
    languageLabel: '語言',
    themeToggle: '切換明暗主題',
    showArchived: '顯示封存',
    paneSidebar: '範圍',
    paneTraffic: '流量',
    paneInspector: '檢視',
    paneAiChat: 'AI 對話',
    sectionClients: '裝置與來源',
    sectionHosts: '主機',
    sectionStreams: '活躍串流',
    sectionMocks: 'Mock / 轉發規則',
    sectionHeaders: '請求標頭規則',
    sectionStreamRules: '串流規則',
    allClients: '全部來源',
    allHosts: '全部主機',
    clearFilters: '清除篩選',
    timelineTitle: '時間軸總覽',
    timelineClearRange: '重設區間',
    colStatus: '狀態',
    colMethod: '方法',
    colUrl: '請求路徑',
    colClient: '來源',
    colChanges: '變更',
    colTime: '耗時',
    emptyTrafficTitle: '目前沒有符合條件的流量記錄',
    emptyTrafficHint: '將瀏覽器、手機或指令列工具代理指向 127.0.0.1:8888，或放寬目前的篩選條件。',
    selectRecordHint: '選擇一筆流量記錄以檢視標頭、解碼內容、串流訊息與修改紀錄。',
    tabOverview: '總覽',
    tabHeaders: '標頭',
    tabBody: '內容',
    tabStream: '串流',
    tabMutations: '變更',
    actionMockFromResponse: '一鍵建立 Mock',
    actionResend: '重新發送',
    actionArchive: '封存',
    actionUnarchive: '取消封存',
    actionDelete: '刪除',
    revealSecret: '點擊顯示敏感內容',
    hideSecret: '隱藏敏感內容',
    requestHeaders: '請求標頭',
    responseHeaders: '回應標頭',
    requestBody: '請求內容',
    responseBody: '回應內容',
    bodyDecodedProtobuf: 'Protobuf 解碼（無 Schema）',
    bodyDecodedBase64: 'Base64 解碼',
    bodyRaw: '原始內容',
    timingWaiting: '等待 (TTFB)',
    timingDownloading: '下載',
    timingTotal: '總計',
    noMutations: '此筆流量未經過 proxybro 修改。',
    noBody: '無內容',
    streamInjectPlaceholder: '輸入要注入的串流訊息內容…',
    streamSendToClient: '推送至用戶端',
    streamSendToServer: '推送至伺服器',
    streamCloseReset: 'TCP 斷線 (Reset)',
    streamCloseWs: 'WS Close (1012)',
    dialogRulesTitle: '流量規則與安全設定',
    dialogRulesDesc: '管理 Mock、forwardTo、標頭規則、串流規則、雙向 Passkey 認證與代理連線。',
    tabMocks: 'Mock / 轉發',
    tabHeaderRules: '標頭規則',
    tabStreamRules: '串流規則',
    tabSecurity: '安全與 Passkey',
    tabSettings: '連線設定',
    addMock: '新增 Mock / 轉發',
    addHeaderRule: '新增標頭規則',
    addStreamRule: '新增串流規則',
    fieldName: '規則名稱',
    fieldMethod: '方法',
    fieldPattern: 'URL 模式（* 單段、** 任意段）',
    fieldAction: '動作',
    fieldStatus: '狀態碼',
    fieldBody: '回應內容',
    fieldDelay: '延遲 (ms)',
    fieldForwardTo: '轉發目標 (forwardTo)',
    fieldClients: '限定來源（逗號分隔，留空表全部）',
    fieldHeaderName: '標頭名稱',
    fieldHeaderValue: '標頭值',
    fieldOperation: '操作',
    fieldMatch: '比對文字',
    fieldReplacement: '替換內容',
    save: '儲存規則',
    cancel: '取消',
    hits: '命中',
    proxyUrlLabel: '本機或區網 proxybro 位址',
    apiKeyLabel: 'API 金鑰（僅存於分頁記憶體，絕不寫入儲存空間）',
    apiKeyMemoryHint: '託管頁面金鑰透過 #key= 傳遞並立即從網址列移除。',
    caDownload: '下載 Root CA 憑證 (.pem)',
    networkProfileLabel: '弱網模擬設定檔',
    networkProfileNone: '正常網路（不限速）',
    validationErrorPrefix: '驗證失敗：',
    chatTitle: 'proxybro AI 助理',
    chatSessionMarker: 'proxybro MCP 對話',
    chatWelcome: '輸入查詢（例如「失敗請求」、「最慢請求」、「建立 503 mock」或詢問 MCP / ai-proxy），我會直接執行低 Token 檢視並同步畫面。',
    chatYou: '你',
    chatAssistant: 'proxybro AI',
    chatPlaceholder: '詢問失敗流量、最慢端點、建立 Mock，或輸入篩選條件…',
    chatSend: '送出',
    chatQuickFailures: '失敗請求',
    chatQuickSlowest: '最慢請求',
    chatQuickChanges: '變更記錄',
    chatQuickMocks: 'Mock 列表',
    chatMcpReply: '本機代理提供 /mcp 與 /app/mcp；靜態文件站也提供 MCP Pages，點擊下方即可一鍵加入本機 ai-proxy。',
    chatAddMcpCta: '一鍵新增到 local ai-proxy',
    chatViewFocused: '已同步切換主畫面篩選條件。',
    chatSelectRecordFirst: '請先在流量列表中點選一筆請求，再請我建立 Mock。',
    chatMockCreated: '已針對該來源建立 Mock 規則',
    chatMatchesSuffix: '筆流量符合條件，已套用篩選。',
    pairRemoteButton: '雙向 Passkey 配對',
    hostPairTitle: '遠端裝置要求連線（主機 Passkey 確認）',
    hostPairDesc: '請核對遠端裝置上的 6 位驗證碼，並使用主機 Passkey 核准配對。',
    hostPairApprovePasskey: '驗證主機 Passkey 並核准',
    hostPairApprove: '核准配對',
    remotePairTitle: '遠端雙向 Passkey 認證',
    remotePairDesc: '非本機 loopback 連線需由主機與本裝置雙方彈出 Passkey 完成互相認證。',
    remotePairStart: '發起配對請求',
    remotePairVerifyClient: '驗證本裝置 Passkey',
    pairDeviceLabel: '裝置名稱',
    pairCodeLabel: '6 位配對驗證碼',
    pairHostStatus: '主機 Passkey 狀態',
    pairClientStatus: '本裝置 Passkey 狀態',
    pairVerified: '已驗證',
    pairWaiting: '等待確認',
    pairReject: '拒絕',
    writePasskeyTitle: '寫入操作 Passkey 二次驗證',
    writePasskeyDesc: '遠端裝置執行寫入變更前，需再次透過本裝置 Passkey 確認授權。',
    writePasskeyConfirm: '使用 Passkey 授權寫入',
    securityLoopbackOnlyBanner: '安全性設定與 Passkey 政策於本機（loopback）修改時仍需驗證主機 Passkey；非 loopback 遠端修改需經由雙向 Passkey 互相認證。',
    securityRequireRemoteAuth: '限制 loopback 以外的遠端連線必須認證',
    securityRequireMutualPasskey: '啟用主機與遠端裝置雙向 Passkey 互相認證',
    securityRequireWritePasskey: '遠端寫入資料時需再次驗證裝置 Passkey',
    securityWriteGraceSeconds: '寫入 Passkey 免重驗寬限秒數（0 表示每次寫入皆驗證）',
    securitySessionTtlMinutes: '遠端已配對 Session 有效時間（分鐘）',
    securityPairedSessions: '已配對的遠端裝置',
    securityNoSessions: '目前沒有活躍的遠端配對裝置。',
    securityRevoke: '撤銷'
  },
  en: {
    appName: 'proxybro',
    connected: 'Connected',
    previewMode: 'Preview',
    reconnect: 'Connect Proxy',
    filterPlaceholder: 'Filter: terms, *, -exclusion, body:word (press / to focus)',
    copyLink: 'Copy Link',
    copiedLink: 'Copied',
    rulesAndSettings: 'Rules & Settings',
    languageLabel: 'Language',
    themeToggle: 'Toggle Light/Dark Theme',
    showArchived: 'Archived',
    paneSidebar: 'Scope',
    paneTraffic: 'Traffic',
    paneInspector: 'Inspect',
    paneAiChat: 'AI Chat',
    sectionClients: 'Clients',
    sectionHosts: 'Hosts',
    sectionStreams: 'Active Streams',
    sectionMocks: 'Mocks / Forward',
    sectionHeaders: 'Header Rules',
    sectionStreamRules: 'Stream Rules',
    allClients: 'All clients',
    allHosts: 'All hosts',
    clearFilters: 'Clear filters',
    timelineTitle: 'Overview Timeline',
    timelineClearRange: 'Reset range',
    colStatus: 'Status',
    colMethod: 'Method',
    colUrl: 'URL',
    colClient: 'Client',
    colChanges: 'Changes',
    colTime: 'Time',
    emptyTrafficTitle: 'No traffic matches the current filters',
    emptyTrafficHint: 'Point a browser, phone, or CLI tool at 127.0.0.1:8888 or broaden your filter.',
    selectRecordHint: 'Select a traffic record to inspect headers, decoded bodies, stream frames, and mutations.',
    tabOverview: 'Overview',
    tabHeaders: 'Headers',
    tabBody: 'Body',
    tabStream: 'Stream',
    tabMutations: 'Changes',
    actionMockFromResponse: 'Mock Response',
    actionResend: 'Resend',
    actionArchive: 'Archive',
    actionUnarchive: 'Unarchive',
    actionDelete: 'Delete',
    revealSecret: 'Click to reveal secret',
    hideSecret: 'Hide secret',
    requestHeaders: 'Request Headers',
    responseHeaders: 'Response Headers',
    requestBody: 'Request Body',
    responseBody: 'Response Body',
    bodyDecodedProtobuf: 'Schema-less Protobuf',
    bodyDecodedBase64: 'Base64 Decoded',
    bodyRaw: 'Raw Payload',
    timingWaiting: 'Waiting (TTFB)',
    timingDownloading: 'Downloading',
    timingTotal: 'Total',
    noMutations: 'proxybro did not modify this traffic record.',
    noBody: 'Empty body',
    streamInjectPlaceholder: 'Message payload to send on this stream…',
    streamSendToClient: 'Send to Client',
    streamSendToServer: 'Send to Server',
    streamCloseReset: 'TCP Reset',
    streamCloseWs: 'WS Close (1012)',
    dialogRulesTitle: 'Traffic Rules & Security Settings',
    dialogRulesDesc: 'Manage mocks, forwardTo rules, header rules, stream rules, mutual Passkey policies, and connection settings.',
    tabMocks: 'Mocks / Forward',
    tabHeaderRules: 'Headers',
    tabStreamRules: 'Streams',
    tabSecurity: 'Security & Passkey',
    tabSettings: 'Connection',
    addMock: 'Add Mock / Forward',
    addHeaderRule: 'Add Header Rule',
    addStreamRule: 'Add Stream Rule',
    fieldName: 'Rule Name',
    fieldMethod: 'Method',
    fieldPattern: 'URL Pattern (* one segment, ** any)',
    fieldAction: 'Action',
    fieldStatus: 'Status',
    fieldBody: 'Response Body',
    fieldDelay: 'Delay (ms)',
    fieldForwardTo: 'Forward To URL',
    fieldClients: 'Target Clients (comma-separated, blank for all)',
    fieldHeaderName: 'Header Name',
    fieldHeaderValue: 'Header Value',
    fieldOperation: 'Operation',
    fieldMatch: 'Match Substring',
    fieldReplacement: 'Replacement',
    save: 'Save Rule',
    cancel: 'Cancel',
    hits: 'hits',
    proxyUrlLabel: 'Local or LAN proxybro URL',
    apiKeyLabel: 'API Key (in-memory only, never stored in web storage)',
    apiKeyMemoryHint: 'Hosted links pass #key= in the fragment and scrub the address bar immediately.',
    caDownload: 'Download Root CA (.pem)',
    networkProfileLabel: 'Slow Network Profile',
    networkProfileNone: 'No throttling',
    validationErrorPrefix: 'Validation refused: ',
    chatTitle: 'proxybro AI Assistant',
    chatSessionMarker: 'proxybro MCP Chat',
    chatWelcome: 'Ask about failures, slowest requests, mocks, changes, MCP / ai-proxy, or type a filter query — I run low-token proxybro tools directly.',
    chatYou: 'You',
    chatAssistant: 'proxybro AI',
    chatPlaceholder: 'Ask about failures, slowest endpoints, create a 503 mock, or filter traffic…',
    chatSend: 'Send',
    chatQuickFailures: 'Failures',
    chatQuickSlowest: 'Slowest',
    chatQuickChanges: 'Changes',
    chatQuickMocks: 'Mocks',
    chatMcpReply: 'Local proxy exposes /mcp and /app/mcp. The static docs site also ships an MCP Page — click below to add it to local ai-proxy.',
    chatAddMcpCta: 'Add to local ai-proxy',
    chatViewFocused: 'Synced the main traffic view.',
    chatSelectRecordFirst: 'Select a traffic record first before creating a quick mock.',
    chatMockCreated: 'Created scoped mock rule',
    chatMatchesSuffix: 'matching record(s); view filter applied.',
    pairRemoteButton: 'Mutual Passkey Pair',
    hostPairTitle: 'Remote Device Pairing (Host Passkey)',
    hostPairDesc: 'Match the 6-digit code shown on the remote device and confirm with this host Passkey.',
    hostPairApprovePasskey: 'Verify Host Passkey & Approve',
    hostPairApprove: 'Approve Pairing',
    remotePairTitle: 'Mutual Passkey Authentication',
    remotePairDesc: 'Non-loopback clients require mutual Passkey verification on both the proxy host and this device.',
    remotePairStart: 'Start Pairing Request',
    remotePairVerifyClient: 'Verify Device Passkey',
    pairDeviceLabel: 'Device Label',
    pairCodeLabel: '6-Digit Verification Code',
    pairHostStatus: 'Host Passkey',
    pairClientStatus: 'This Device Passkey',
    pairVerified: 'Verified',
    pairWaiting: 'Waiting',
    pairReject: 'Reject',
    writePasskeyTitle: 'Write Passkey Re-Verification',
    writePasskeyDesc: 'Confirm with this device Passkey before writing changes to the proxy server.',
    writePasskeyConfirm: 'Authorize Write with Passkey',
    securityLoopbackOnlyBanner: 'Security writes require Host Passkey verification on loopback; non-loopback security writes require Mutual Passkey approval (Client + Host).',
    securityRequireRemoteAuth: 'Require authentication for all non-loopback clients',
    securityRequireMutualPasskey: 'Require mutual Host + Client Passkey pairing',
    securityRequireWritePasskey: 'Require fresh Client Passkey verification on writes',
    securityWriteGraceSeconds: 'Write Passkey grace window in seconds (0 = every write)',
    securitySessionTtlMinutes: 'Paired session lifetime (minutes)',
    securityPairedSessions: 'Paired Remote Sessions',
    securityNoSessions: 'No active remote sessions.',
    securityRevoke: 'Revoke'
  },
  ja: {
    appName: 'proxybro',
    connected: '接続済み',
    previewMode: 'プレビュー',
    reconnect: 'プロキシへ接続',
    filterPlaceholder: '絞り込み：語句、*、-除外、body:キーワード（/ で移動）',
    copyLink: 'リンクをコピー',
    copiedLink: 'コピー済み',
    rulesAndSettings: 'ルールと設定',
    languageLabel: '言語',
    themeToggle: 'ライト／ダーク切替',
    showArchived: 'アーカイブ表示',
    paneSidebar: 'スコープ',
    paneTraffic: '通信',
    paneInspector: '詳細',
    paneAiChat: 'AI チャット',
    sectionClients: 'クライアント',
    sectionHosts: 'ホスト',
    sectionStreams: 'アクティブストリーム',
    sectionMocks: 'モック／転送',
    sectionHeaders: 'ヘッダールール',
    sectionStreamRules: 'ストリームルール',
    allClients: 'すべてのクライアント',
    allHosts: 'すべてのホスト',
    clearFilters: '条件をクリア',
    timelineTitle: 'タイムライン概要',
    timelineClearRange: '範囲リセット',
    colStatus: '状態',
    colMethod: 'メソッド',
    colUrl: 'URL',
    colClient: '送信元',
    colChanges: '改変',
    colTime: '時間',
    emptyTrafficTitle: '条件に一致する通信記録がありません',
    emptyTrafficHint: 'ブラウザや端末のプロキシを 127.0.0.1:8888 に設定するか、条件を緩和してください。',
    selectRecordHint: 'レコードを選択するとヘッダー・デコード済みボディ・ストリーム・変更履歴を確認できます。',
    tabOverview: '概要',
    tabHeaders: 'ヘッダー',
    tabBody: 'ボディ',
    tabStream: 'ストリーム',
    tabMutations: '変更',
    actionMockFromResponse: '応答からモック作成',
    actionResend: '再送信',
    actionArchive: 'アーカイブ',
    actionUnarchive: '復元',
    actionDelete: '削除',
    revealSecret: 'クリックしてシークレットを表示',
    hideSecret: 'シークレットを隠す',
    requestHeaders: 'リクエストヘッダー',
    responseHeaders: 'レスポンスヘッダー',
    requestBody: 'リクエストボディ',
    responseBody: 'レスポンスボディ',
    bodyDecodedProtobuf: 'Protobuf デコード（スキーマ不要）',
    bodyDecodedBase64: 'Base64 デコード',
    bodyRaw: '生データ',
    timingWaiting: '待機 (TTFB)',
    timingDownloading: '受信',
    timingTotal: '合計',
    noMutations: 'proxybro による変更はありません。',
    noBody: 'ボディなし',
    streamInjectPlaceholder: '送信するストリームメッセージを入力…',
    streamSendToClient: 'クライアントへ送信',
    streamSendToServer: 'サーバーへ送信',
    streamCloseReset: 'TCP リセット切断',
    streamCloseWs: 'WS Close (1012)',
    dialogRulesTitle: 'トラフィックルールとセキュリティ設定',
    dialogRulesDesc: 'モック、forwardTo 転送、ヘッダールール、ストリームルール、相互 Passkey 認証を管理します。',
    tabMocks: 'モック／転送',
    tabHeaderRules: 'ヘッダー',
    tabStreamRules: 'ストリーム',
    tabSecurity: 'セキュリティ / Passkey',
    tabSettings: '接続設定',
    addMock: 'モック／転送を追加',
    addHeaderRule: 'ヘッダールールを追加',
    addStreamRule: 'ストリームルールを追加',
    fieldName: 'ルール名',
    fieldMethod: 'メソッド',
    fieldPattern: 'URL パターン（* 1セグメント、** 任意）',
    fieldAction: 'アクション',
    fieldStatus: 'ステータス',
    fieldBody: 'レスポンスボディ',
    fieldDelay: '遅延 (ms)',
    fieldForwardTo: '転送先 (forwardTo)',
    fieldClients: '対象クライアント（カンマ区切り、空で全体）',
    fieldHeaderName: 'ヘッダー名',
    fieldHeaderValue: 'ヘッダー値',
    fieldOperation: '操作',
    fieldMatch: '一致文字列',
    fieldReplacement: '置換文字列',
    save: '保存',
    cancel: 'キャンセル',
    hits: 'ヒット',
    proxyUrlLabel: 'ローカル／LAN proxybro URL',
    apiKeyLabel: 'API キー（タブメモリのみ保持、ストレージ保存なし）',
    apiKeyMemoryHint: 'ホスト版リンクの #key= は直ちにアドレスバーから消去されます。',
    caDownload: 'Root CA 証明書をダウンロード (.pem)',
    networkProfileLabel: '低速ネットワークプロファイル',
    networkProfileNone: '制限なし',
    validationErrorPrefix: '検証エラー：',
    chatTitle: 'proxybro AI アシスタント',
    chatSessionMarker: 'proxybro MCP チャット',
    chatWelcome: 'エラー一覧・最も遅いリクエスト・モック作成・MCP / ai-proxy について質問すると、低トークンのツールで直接解析します。',
    chatYou: 'あなた',
    chatAssistant: 'proxybro AI',
    chatPlaceholder: 'エラー通信、遅いエンドポイント、503 モック作成などを入力…',
    chatSend: '送信',
    chatQuickFailures: 'エラー',
    chatQuickSlowest: '最遅',
    chatQuickChanges: '変更履歴',
    chatQuickMocks: 'モック',
    chatMcpReply: 'ローカルプロキシは /mcp と /app/mcp を提供し、静的ドキュメントにも MCP Page があります。下からワンクリックで追加できます。',
    chatAddMcpCta: 'local ai-proxy へワンクリック追加',
    chatViewFocused: 'メイン画面の絞り込みを同期しました。',
    chatSelectRecordFirst: '先にトラフィックレコードを 1 件選択してください。',
    chatMockCreated: 'モックルールを作成しました',
    chatMatchesSuffix: '件一致しました（フィルタ適用済み）。',
    pairRemoteButton: '相互 Passkey ペアリング',
    hostPairTitle: 'リモート端末のペアリング承認（ホスト Passkey）',
    hostPairDesc: 'リモート端末に表示された 6 桁のコードを確認し、ホストの Passkey で承認してください。',
    hostPairApprovePasskey: 'ホスト Passkey で承認',
    hostPairApprove: '承認する',
    remotePairTitle: '相互 Passkey 認証',
    remotePairDesc: 'loopback 以外の接続にはホストとこの端末の双方で Passkey 認証が必要です。',
    remotePairStart: 'ペアリング開始',
    remotePairVerifyClient: 'この端末の Passkey を認証',
    pairDeviceLabel: '端末名',
    pairCodeLabel: '6 桁の確認コード',
    pairHostStatus: 'ホスト Passkey',
    pairClientStatus: 'この端末 Passkey',
    pairVerified: '認証済み',
    pairWaiting: '待機中',
    pairReject: '拒否',
    writePasskeyTitle: '書き込み操作の Passkey 再認証',
    writePasskeyDesc: 'リモート端末からの書き込みには、都度 Passkey の確認が必要です。',
    writePasskeyConfirm: 'Passkey で書き込みを許可',
    securityLoopbackOnlyBanner: 'セキュリティ設定の変更は loopback 上でもホスト Passkey 認証が必要であり、リモートからの変更には相互 Passkey 認証が必要です。',
    securityRequireRemoteAuth: 'loopback 以外の接続に認証を必須化',
    securityRequireMutualPasskey: 'ホスト＋クライアント相互 Passkey ペアリングを必須化',
    securityRequireWritePasskey: '書き込み操作ごとにクライアント Passkey 再認証を必須化',
    securityWriteGraceSeconds: '書き込み Passkey 猶予秒数（0 = 毎回認証）',
    securitySessionTtlMinutes: 'ペアリング済みセッション有効期限（分）',
    securityPairedSessions: 'ペアリング済みリモート端末',
    securityNoSessions: 'アクティブなリモートセッションはありません。',
    securityRevoke: '失効'
  },
  ko: {
    appName: 'proxybro',
    connected: '연결됨',
    previewMode: '미리보기',
    reconnect: '프록시 연결',
    filterPlaceholder: '필터: 검색어, *, -제외, body:단어 (/ 키로 이동)',
    copyLink: '링크 복사',
    copiedLink: '복사됨',
    rulesAndSettings: '규칙 및 설정',
    languageLabel: '언어',
    themeToggle: '라이트/다크 전환',
    showArchived: '보관함',
    paneSidebar: '범위',
    paneTraffic: '트래픽',
    paneInspector: '검사',
    paneAiChat: 'AI 채팅',
    sectionClients: '클라이언트',
    sectionHosts: '호스트',
    sectionStreams: '활성 스트림',
    sectionMocks: 'Mock / 포워드',
    sectionHeaders: '헤더 규칙',
    sectionStreamRules: '스트림 규칙',
    allClients: '모든 클라이언트',
    allHosts: '모든 호스트',
    clearFilters: '초기화',
    timelineTitle: '타임라인 개요',
    timelineClearRange: '구간 초기화',
    colStatus: '상태',
    colMethod: '메서드',
    colUrl: 'URL',
    colClient: '출처',
    colChanges: '변경',
    colTime: '시간',
    emptyTrafficTitle: '현재 필터와 일치하는 트래픽이 없습니다',
    emptyTrafficHint: '브라우저·모바일·CLI 프록시를 127.0.0.1:8888로 지정하거나 필터를 완화해 보세요.',
    selectRecordHint: '트래픽을 선택해 헤더, 디코딩된 본문, 스트림 메시지, 변경 내역을 확인하세요.',
    tabOverview: '개요',
    tabHeaders: '헤더',
    tabBody: '본문',
    tabStream: '스트림',
    tabMutations: '변경',
    actionMockFromResponse: '응답으로 Mock 생성',
    actionResend: '재전송',
    actionArchive: '보관',
    actionUnarchive: '보관 해제',
    actionDelete: '삭제',
    revealSecret: '클릭하여 민감 정보 보기',
    hideSecret: '민감 정보 숨기기',
    requestHeaders: '요청 헤더',
    responseHeaders: '응답 헤더',
    requestBody: '요청 본문',
    responseBody: '응답 본문',
    bodyDecodedProtobuf: 'Protobuf 디코딩 (스키마 불필요)',
    bodyDecodedBase64: 'Base64 디코딩',
    bodyRaw: '원본 데이터',
    timingWaiting: '대기 (TTFB)',
    timingDownloading: '다운로드',
    timingTotal: '합계',
    noMutations: 'proxybro가 변경한 항목이 없습니다.',
    noBody: '본문 없음',
    streamInjectPlaceholder: '스트림으로 전송할 메시지 입력…',
    streamSendToClient: '클라이언트로 전송',
    streamSendToServer: '서버로 전송',
    streamCloseReset: 'TCP 리셋 종료',
    streamCloseWs: 'WS Close (1012)',
    dialogRulesTitle: '트래픽 규칙 및 보안 설정',
    dialogRulesDesc: 'Mock, forwardTo, 헤더 규칙, 스트림 규칙, 상호 Passkey 인증 및 연결을 관리합니다.',
    tabMocks: 'Mock / 포워드',
    tabHeaderRules: '헤더 규칙',
    tabStreamRules: '스트림 규칙',
    tabSecurity: '보안 및 Passkey',
    tabSettings: '연결 설정',
    addMock: 'Mock / 포워드 추가',
    addHeaderRule: '헤더 규칙 추가',
    addStreamRule: '스트림 규칙 추가',
    fieldName: '규칙 이름',
    fieldMethod: '메서드',
    fieldPattern: 'URL 패턴 (* 한 세그먼트, ** 전체)',
    fieldAction: '동작',
    fieldStatus: '상태 코드',
    fieldBody: '응답 본문',
    fieldDelay: '지연 (ms)',
    fieldForwardTo: '포워드 대상 (forwardTo)',
    fieldClients: '대상 클라이언트 (쉼표 구분, 비우면 전체)',
    fieldHeaderName: '헤더 이름',
    fieldHeaderValue: '헤더 값',
    fieldOperation: '작업',
    fieldMatch: '일치 문자열',
    fieldReplacement: '치환 문자열',
    save: '저장',
    cancel: '취소',
    hits: '적중',
    proxyUrlLabel: '로컬/LAN proxybro 주소',
    apiKeyLabel: 'API 키 (탭 메모리에만 유지, 웹 스토리지 저장 금지)',
    apiKeyMemoryHint: '호스팅 링크의 #key= 값은 주소창에서 즉시 제거됩니다.',
    caDownload: 'Root CA 인증서 다운로드 (.pem)',
    networkProfileLabel: '느린 네트워크 프로필',
    networkProfileNone: '제한 없음',
    validationErrorPrefix: '검증 거부: ',
    chatTitle: 'proxybro AI 어시스턴트',
    chatSessionMarker: 'proxybro MCP 채팅',
    chatWelcome: '실패 요청, 가장 느린 요청, Mock 생성 또는 MCP / ai-proxy에 대해 물어보세요. 저토큰 도구로 바로 분석합니다.',
    chatYou: '나',
    chatAssistant: 'proxybro AI',
    chatPlaceholder: '실패 트래픽, 느린 API, 503 Mock 생성 또는 검색어 입력…',
    chatSend: '전송',
    chatQuickFailures: '실패',
    chatQuickSlowest: '최저속',
    chatQuickChanges: '변경 내역',
    chatQuickMocks: 'Mock',
    chatMcpReply: '로컬 프록시는 /mcp 및 /app/mcp를 제공하며 정적 문서 MCP Page도 아래 버튼으로 원클릭 등록할 수 있습니다.',
    chatAddMcpCta: 'local ai-proxy에 원클릭 추가',
    chatViewFocused: '메인 화면 필터를 동기화했습니다.',
    chatSelectRecordFirst: '먼저 트래픽 목록에서 요청을 하나 선택해 주세요.',
    chatMockCreated: 'Mock 규칙을 생성했습니다',
    chatMatchesSuffix: '건 일치 (필터 적용됨).',
    pairRemoteButton: '상호 Passkey 페어링',
    hostPairTitle: '원격 기기 연결 승인 (호스트 Passkey)',
    hostPairDesc: '원격 기기의 6자리 코드를 확인하고 호스트 Passkey로 승인하세요.',
    hostPairApprovePasskey: '호스트 Passkey 인증 및 승인',
    hostPairApprove: '승인',
    remotePairTitle: '상호 Passkey 인증',
    remotePairDesc: 'loopback 외부 연결은 호스트와 이 기기 양쪽 모두 Passkey 상호 인증이 필요합니다.',
    remotePairStart: '페어링 요청 시작',
    remotePairVerifyClient: '이 기기 Passkey 인증',
    pairDeviceLabel: '기기 이름',
    pairCodeLabel: '6자리 확인 코드',
    pairHostStatus: '호스트 Passkey',
    pairClientStatus: '이 기기 Passkey',
    pairVerified: '인증 완료',
    pairWaiting: '대기 중',
    pairReject: '거부',
    writePasskeyTitle: '쓰기 작업 Passkey 재인증',
    writePasskeyDesc: '원격 기기에서 데이터를 수정하려면 기기 Passkey로 다시 확인해야 합니다.',
    writePasskeyConfirm: 'Passkey로 쓰기 승인',
    securityLoopbackOnlyBanner: '보안 설정 변경은 loopback에서도 호스트 Passkey 인증이 필요하며, 원격 변경은 양방향 Passkey 상호 인증이 필요합니다.',
    securityRequireRemoteAuth: 'loopback 외 모든 원격 연결에 인증 필수',
    securityRequireMutualPasskey: '호스트 + 클라이언트 상호 Passkey 페어링 필수',
    securityRequireWritePasskey: '원격 쓰기 작업 시 클라이언트 Passkey 재인증 필수',
    securityWriteGraceSeconds: '쓰기 Passkey 유예 시간(초, 0 = 매 쓰기마다 인증)',
    securitySessionTtlMinutes: '페어링 세션 유효 시간(분)',
    securityPairedSessions: '페어링된 원격 기기',
    securityNoSessions: '활성 원격 세션이 없습니다.',
    securityRevoke: '해제'
  }
};
