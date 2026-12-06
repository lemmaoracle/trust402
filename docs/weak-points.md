# Trust402 — 弱いところと正直な線引き

ZK を使う理由（why-zk-proofs）で主張していることと、今日の実装（`main` と
`feat/proof-gated-swap-signer`）がどこまで本当かを実コードで照合した結果。
「配線済み」「提出文で線を引く」「将来課題」の3つで整理する。

読み方：**配線済み** はコードで示せる。**提出文で線を引く** は主張を弱めて正直に
書く。**将来課題** は今回のスコープ外と明記する。

---

## A. プライバシー・選択的開示

### A1. 証明の生成が Lemma API 経由（witness がサーバへ送られる）★最重要
- `prover.prove(client, { circuitId, witness })` は非公開入力をサービスに送る。
  生成側では「何も明かさない」が崩れている。検証側の選択的開示は成立。
- **提出文で線を引く / 将来課題**：「現行の prove は Lemma API 経由。署名者側で
  snarkjs を回すローカル証明は未配線」。将来課題の筆頭。

### A2. `credentialCommitmentPublic` が固定で証明同士がリンクできる
- 同じエージェントの証明は同じ commitment を持つ。attestation を並べると追跡できる。
- **提出文で線を引く / 将来課題**：「身元の詳細は出さない。ただし同一性のリンクは
  可能。証明ごとの commitment 変換・回転は今後」。

### A3. `intentHash` に salt が無いと総当たりで取引を照合できる
- **配線済み（PR の更新分）**：`SwapIntent` に `salt` を追加し、ハッシュに混ぜた
  （`randomIntentSalt` で 32 byte を自動生成）。低エントロピーなフィールドの
  列挙は効かなくなる。ゲート側の一回性判定（B3）は salt を除いた
  `hashSwapIntentFields` で行うので、再接続で salt が変わっても同じ取引は同じ id。

### A4. 実効上限（gate の `maxSpend`）が公開入力
- credential 側の `spendLimit` は非公開だが、ゲートの `maxSpend` は公開入力。
- **Q&A の表現を直す**：「credential の上限は出さない。ゲートの上限は公開入力」。

---

## B. 執行の強さ

### B1. ゲート・鍵・witness が同一プロセス
- **提出文で線を引く**：「ゲートは署名者の手前に置く設計。強制力は署名者の分離度
  に依存し、TEE・リモート署名者・HSM への分離は未実装」。

### B2. credential lifecycle は swap circuit の外
- `swap-intent-v5` は intent の validUntil / deadline を証明する。recipient は
  intentHash の原像として署名ゲートが照合する。credential 自体の失効・有効期限は
  回路入力に無い。
- **配線済み**：署名ゲートの `verify` が `agent-identity-v1` の lifecycle
  （未失効・期限内）を併せて確認する。身元の有効性は swap 証明とは別の証明が担う。

### B3. 累積上限と nonce の一回性
- **配線済み**：署名者ラッパーの `replayGuard` に `approvedIntentGuard`（pre-tool
  の exact intent + proof を消費）と `cumulativeGuard`（日次累積）を compose。
  approval が無い・使い切った・USD が一致しない署名は fail-close。累積額は永続
  ledger が判定する。`wrapSignerWithProofWithLedger` は後方互換のヘルパーとして残る
  が、pre-tool 経路では使わない。

### B4. USD 換算は回路外・`attemptedSpend` は自己申告
- **配線済み（PR の更新分）**：`confirmUsd` を追加。verify の後・署名の前に、ゲートが
  quote から再計算した USD を intent の `usdAmount` と照合し、不一致は
  `USD_MISMATCH`。回路が保証するのは「申告額が上限以下」まで。
- **Q&A の表現**：「回路は申告額の上限充足を判定し、換算の正しさはゲートの照合が担保する」。

### B5. フック層は proof checkpoint、強制力の土台は署名ゲート
- `PreToolUse`（Claude Code）と `tool.execute.before`（OpenCode）は、ツール実行前に
  args から取引を読み、quote で USD を固定して `swap-intent-v5` を prove / verify し、
  intent・proof・nonce を承認台帳へ記録する。拒否ならツールは実行されない。
- フックは USD・期限・recipient・累積予算を事前判定しない。proof が作れるかで
  allow / deny を決め、上限超過は circuit assertion で `PROOF_FAILED` になる。状態を持つ累積予算、replay、recipient、expiry は署名ゲートが強制する。
- フックは暗号学的な強制点ではない。harness がフックを呼ばない構成、matcher から
  外れたツール名、エージェントがフック設定を変えられる環境では効かない。強制力の土台は、
  鍵の内側にある署名ゲート（`wrapSignerWithProof` の proof・recipient・`confirmUsd`）
  に置く。
- 鍵はゲート入りツールの内側にだけ置き、フックには置かない。フックの設定と承認台帳は
  trusted policy inputs なので、エージェントが書けるプロジェクト内に置かない
  （例：`~/.config/trust402` と `~/.local/state/trust402`）。
- ファイル台帳はディレクトリ `0700`・ファイル `0600` だが、同一ユーザーでファイル
  システムを自由に触れるエージェントには境界にならない。別ユーザー／プロセスの分離が
  必要。台帳の read-modify-write もプロセス間ロックが無いので、同時実行するなら
  1エージェント1ゲートか DB に置き換える。
- フックが見るのは実行前のツール引数まで。quote の再取得と USD の最終確認は署名ゲートの
  `confirmUsd` が担う。

---

## C. 発行と信頼

### C1. credential の発行真正性は回路の外
- **配線済み（PR の更新分）**：`registeredCommitment`（または `registeredCommitments`）
  を渡すと、ゲートが intent に紐づく commitment を pin した値と照合し、不一致は
  fail-close。自己発行の credential は通らない。
- **残る線**：pin する値の出所（レジストリ）は demo が供給する。上流の発行者署名
  検証まではスコープ外と明記。

### C2. `swap-intent-v5` の trusted setup と verifier
- **提出文で線を引く**：「デモ用の setup ceremony（単独 contribute）。
  本番は複数参加の ceremony と別の vkey を使用」。
- **将来**：`@lemmaoracle/cauldron` を使えば TEE 上で setup を実行できる。
  今回は未実施で、現在の vkey は demo 用のまま。
- **現状**：v5 は Lemma に IPFS artifact 付きで登録済み。Unichain Sepolia の
  verifier は `0xC1a0618766238B4f4A3adB58cEBe71bFB4533430` にデプロイ済み。
  demo は proof の public binding もローカル確認する。

### C3. 実行時の Lemma / IPFS 依存（A1 と同根）
- **提出文で線を引く / 将来課題**：circuit metadata は Lemma API、wasm/zkey は
  IPFS から取得し、Groth16 の計算自体は snarkjs でローカル実行する。初回は
  artifact 取得にネットワークが必要。
- attestation 提出と `@lemmaoracle/verify` のローカル検証は標準フロー未配線。

---

## まとめ：優先順位

配線済み（この PR で実装・テスト）：
- B3 一回性（`replayGuard`）と累積上限（台帳）
- B4 quote からの USD 再計算（`confirmUsd`）
- C1 登録済み commitment の pin（`registeredCommitment`）
- A3 intent ハッシュの salt
- フック層（Claude Code `PreToolUse` / OpenCode `tool.execute.before`）とファイル承認台帳

demo 側で配線する（本 PR の範囲外・次の一手）：
- B2 identity 証明の有効性を demo の verify に併用
- B3 台帳の永続化（`ledgerStore` の注入）
- C1 レジストリの供給

提出文・README で線を引く：
- A1/C3 prove は Lemma API 経由（ローカル証明は今後）
- B1 ゲートと鍵が同一プロセス（分離は今後）
- B5 フックは意味の層の点検口。強制力の土台は署名ゲートで、設定と承認台帳は
  エージェントが書けない場所に置く
- A2 のリンク可能性、A4 上限の公開範囲、C2 デモ用 ceremony
