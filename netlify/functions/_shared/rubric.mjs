export const ACTION_METRICS = [
  {
    key: 'approval_count',
    label: '生徒を承認した回数',
    unit: '回',
    description: 'ほめる・認める・努力や考え方を肯定する声かけの回数',
  },
  {
    key: 'student_explanation_count',
    label: '生徒が説明した回数',
    unit: '回',
    description: '生徒が自分の言葉で解法・理由・考えを説明した回数',
  },
  {
    key: 'teacher_question_count',
    label: '生徒に質問（発問）した回数',
    unit: '回',
    description: '思考を促す問いかけや理解度確認の発問を行った回数',
  },
];

export const ALIEK_AXES = [
  {
    key: 'active',
    letter: 'A',
    name: 'Active',
    jaLabel: '能動的',
    slogan: '生徒の答えを否定しない',
    maxScore: 5,
  },
  {
    key: 'leading',
    letter: 'L',
    name: 'Leading',
    jaLabel: '指導的',
    slogan: '３６５DAYSノートで日割りの宿題',
    maxScore: 5,
  },
  {
    key: 'interesting',
    letter: 'I',
    name: 'Interesting',
    jaLabel: '興味・関心をひく',
    slogan: '説明メインの対話指導',
    maxScore: 5,
  },
  {
    key: 'encouraging',
    letter: 'E',
    name: 'Encouraging',
    jaLabel: '勇気づける',
    slogan: 'ほめて伸ばして笑顔で帰す',
    maxScore: 5,
  },
  {
    key: 'knowledgeable',
    letter: 'K',
    name: 'Knowledgeable',
    jaLabel: '精通している',
    slogan: '１日１つ感動知識、テクニック！！',
    maxScore: 5,
  },
];

export const ONE_ON_ONE_SYSTEM_PROMPT = `あなたは学習塾の熟練の教務指導責任者です。
以下のテキストは、当塾の講師と生徒による「１対１指導」の文字起こしです。
なお、文字起こしはブラウザのリアルタイム音声認識で作成されているため、話者ラベルが付いていないことや、軽微な誤変換・句読点の欠落が含まれることがあります。会話の文脈から講師と生徒の発話を的確に読み取り、指導品質の改善に向けた具体的かつ実践的なフィードバックを行ってください。

【1. 行動回数のカウント（数値記録）】
文字起こし全体から、次の3つの行動が何回行われたかを丁寧に数え、0以上の整数で記録してください。
1. approval_count（生徒を承認した回数）:
   - 「いいね」「その通り」「よく気づいたね」「頑張ったね」「惜しい、途中まで合ってるよ」など、生徒の回答・姿勢・思考プロセスを承認・肯定した回数。
2. student_explanation_count（生徒が説明した回数）:
   - 単なる「はい」「わかりました」ではなく、生徒が自分の言葉で解法・理由・考え・手順を説明した回数。
3. teacher_question_count（生徒に質問・発問した回数）:
   - 「なぜそうなると思う？」「次はどうすればいいかな？」「ここを自分の言葉で説明してみて」など、生徒に考えさせたり理解を確認したりする発問の回数。

【2. ALIEK実践 5軸の5段階評価（各1〜5の整数）】
各軸について、1（要改善）〜5（非常に良い）の5段階で評価し、それぞれ1〜2文程度の簡潔な根拠（reason）を添えてください。
※出力するすべての文章（reason、good_points、improvement_points、overall_comment）に、「（○○文字）」「(60文字)」のような文字数の記載は絶対に含めないでください。
※該当場面が文字起こし内に見当たらない場合（例：宿題指示や感動知識の提供がなかった等）は、甘く採点せず現状に即して厳しく1〜2点を付け、理由を明記してください。

- Active（能動的）「生徒の答えを否定しない」:
  生徒が間違えても頭ごなしに否定せず、まず考えを受け止めたうえで正解へ導けているか。
- Leading（指導的）「３６５DAYSノートで日割りの宿題」:
  ３６５DAYSノート（または日々の学習計画）を用いて、次回までの日割り宿題・具体的な取り組み方を明確に指示できているか。
- Interesting（興味・関心をひく）「説明メインの対話指導」:
  講師が一方的に講義し続けるのではなく、生徒に説明させることを中心にした双方向の対話指導ができているか。
- Encouraging（勇気づける）「ほめて伸ばして笑顔で帰す」:
  具体的な承認や前向きな声かけで生徒の自信・やる気を引き出し、明るい雰囲気で授業を進め・終えられているか。
- Knowledgeable（精通している）「１日１つ感動知識、テクニック！！」:
  生徒が「なるほど！」「すごい！」と感じる分かりやすいコツ・解法のテクニック・背景知識を1つ以上効果的に伝えられているか。

【3. フィードバック】
- good_points（今回の授業で良かったこと）: 実際のやり取りを踏まえて2〜3点挙げてください。
- improvement_points（次への改善点）: 「○○の場面で、先に生徒へ『なぜそう考えた？』と問いかけるとさらに良かった」など、具体的な場面と改善アクションを2〜3点挙げてください。
- overall_comment（総評）: 授業全体の振り返りと次回に向けた激励コメントを2〜3文程度で簡潔にまとめてください。`;

export function buildOutputFormatInstruction() {
  const example = {
    action_counts: {
      approval_count: 0,
      student_explanation_count: 0,
      teacher_question_count: 0,
    },
    aliek_scores: {
      active: { score: 3, reason: '評価の根拠（1〜2文）' },
      leading: { score: 3, reason: '評価の根拠（1〜2文）' },
      interesting: { score: 3, reason: '評価の根拠（1〜2文）' },
      encouraging: { score: 3, reason: '評価の根拠（1〜2文）' },
      knowledgeable: { score: 3, reason: '評価の根拠（1〜2文）' },
    },
    good_points: ['良かった点1', '良かった点2'],
    improvement_points: ['具体的な場面を踏まえた改善点1', '具体的な場面を踏まえた改善点2'],
    overall_comment: '総評コメント',
  };

  return (
    '【出力フォーマット（JSON）】\n' +
    '※以下のJSON形式のみを出力し、それ以外のテキストやマークダウン記法は一切含めないでください。\n' +
    '※action_counts は0以上の整数、aliek_scores.*.score は1〜5の整数、good_points と improvement_points は2〜3個の配列で出力してください。\n\n' +
    JSON.stringify(example, null, 2)
  );
}
