# Evaluation results

Generated: 2026-12-27T09:24:18.314Z

Model: `deepseek-flash`

Cases: 30 (problem 15 / clean 15)

| Metric | Result |
| --- | --- |
| 结构化输出成功率 | 100.0% (30/30) |
| 规则问题召回 | 8/8 (100.0%) |
| AI 语义类别召回 | 7/7 (100.0%) |
| 干净样例误报（任一引擎） | 0/15 (0.0%) |
| AI 调用失败 | 0 |
| 平均延迟 | 645 ms |

## Per-case detail

| id | source | expected rules | detected rules | expected AI | detected AI | AI status | latency ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P01 | 設定を保存します.変更はできません。 | punctuation | punctuation | - | - | ok | 767 |
| P02 | これは必須です。でも、任意だ。 | tone | tone | - | - | ok | 1037 |
| P03 | こんにちは{name | placeholder | placeholder | - | - | ok | 449 |
| P04 | {name}さん、{name}さん | placeholder | placeholder | - | - | ok | 424 |
| P05 | 保存してください | length | length | - | - | ok | 428 |
| P06 | はい,どうぞ | punctuation | punctuation | - | - | ok | 529 |
| P07 | これは。。間違い | punctuation | punctuation | - | - | ok | 947 |
| P08 |  ログイン | punctuation | punctuation | - | - | ok | 446 |
| P09 | ご覧になられますか | - | - | keigo | keigo | ok | 705 |
| P10 | あなたのパスワードを入力してください | - | - | naturalness | naturalness | ok | 723 |
| P11 | ログイン画面でサインインしてください。 | - | - | terminology | terminology | ok | 819 |
| P12 | エラーが発生しました。 | - | - | clarity | clarity | ok | 921 |
| P13 | ご確認のほど、よろしくお願いいたします。 | - | - | keigo | keigo | ok | 1127 |
| P14 | 許可しないわけではありません。 | - | - | clarity | clarity | ok | 609 |
| P15 | お客様が送信いたします。 | - | - | keigo | keigo | ok | 824 |
| C01 | 保存しました。 | - | - | - | - | ok | 512 |
| C02 | 設定を保存します。 | - | - | - | - | ok | 465 |
| C03 | パスワードを入力してください。 | - | - | - | - | ok | 477 |
| C04 | メールアドレスが確認できませんでした。入力内容をご確認ください。 | - | - | - | - | ok | 570 |
| C05 | 通知をオンにしました。 | - | - | - | - | ok | 533 |
| C06 | 検索結果がありません。検索条件を変えてお試しください。 | - | - | - | - | ok | 520 |
| C07 | この操作は取り消せません。 | - | - | - | - | ok | 636 |
| C08 | この項目を削除しますか？この操作は取り消せません。 | - | - | - | - | ok | 587 |
| C09 | アカウントを作成します。 | - | - | - | - | ok | 512 |
| C10 | ログインに失敗しました。パスワードをご確認ください。 | - | - | - | - | ok | 820 |
| C11 | 読み込み中です。 | - | - | - | - | ok | 507 |
| C12 | 変更内容を保存しますか？ | - | - | - | - | ok | 452 |
| C13 | お気に入りに追加しました。 | - | - | - | - | ok | 740 |
| C14 | プロフィール写真を撮影するためにカメラを使用します。 | - | - | - | - | ok | 651 |
| C15 | アップデートが完了しました。 | - | - | - | - | ok | 625 |

## Clean-case false positives

| id | source | rule issues | AI categories |
| --- | --- | --- | --- |
| - | - | - | - |

## Notes

- "召回"按预先标注的类别计数；AI 类别可能返回多个，命中任一即可。
- 干净样例误报 = 标注为干净，但规则或 AI 至少返回一条 issue。
- 本轮结果受模型随机性与当时 API 状态影响；不要把数字当作绝对结论。
- 本轮是评测脚本的实际输出，不包含任何 API Key 或用户隐私数据。
