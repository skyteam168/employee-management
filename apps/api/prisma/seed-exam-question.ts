/**
 * 题库演示数据（M3-01），幂等：按固定编号 Q-2026-0001～0009 判断是否已存在。
 * 用法：cd apps/api && npx tsx prisma/seed-exam-question.ts
 * 覆盖六类题型：单选 2、多选 2、判断 1、填空 1、简答 1、实操 2（含评分表）。
 * 只用演示数据，不动任何账号口令；生产环境不要执行。
 */
import { PrismaClient } from '@prisma/client';

// ===== 生产防线（M6-30-6）：演示数据一律不准进正式库 =====
// 不设 SEED_DEMO=1 直接拒绝执行，避免在生产机上误跑演示种子脚本。
if (process.env.SEED_DEMO !== '1') {
  console.error(
    [
      '',
      '✖ 拒绝执行：prisma/seed-exam-question.ts 是演示数据播种脚本，只允许在开发/演示环境使用。',
      '',
      '  · 本地演示环境确需播种：SEED_DEMO=1 pnpm tsx prisma/seed-exam-question.ts',
      '  · 生产首次部署建管理员：RUN_SEED=1 ./infra/deploy.sh（走 scripts/init-admin.mjs）',
      '  · 正式库去演示化：node scripts/prune-demo.mjs --dry-run',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

const prisma = new PrismaClient();

type SeedOption = { key: string; zh: string; vi: string; en?: string; correct?: boolean };
type SeedRubric = { zh: string; vi: string; en?: string; score: number; criteriaZh?: string; criteriaVi?: string };

type SeedQuestion = {
  code: string;
  type: 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'TRUE_FALSE' | 'FILL_BLANK' | 'SHORT_ANSWER' | 'PRACTICAL';
  contentZh: string;
  contentVi: string;
  contentEn?: string;
  score: number;
  options?: SeedOption[];
  fillAnswers?: string[];
  answerZh?: string;
  answerVi?: string;
  analysisZh?: string;
  analysisVi?: string;
  rubrics?: SeedRubric[];
};

const QUESTIONS: SeedQuestion[] = [
  {
    code: 'Q-2026-0001',
    type: 'SINGLE_CHOICE',
    contentZh: '飞织鞋面开机前，第一件必须确认的事项是什么？',
    contentVi: 'Trước khi khởi động máy dệt Flyknit, việc đầu tiên phải xác nhận là gì?',
    contentEn: 'What must be confirmed first before starting a Flyknit upper machine?',
    score: 5,
    options: [
      { key: 'A', zh: '机台安全门已关闭且光栅正常', vi: 'Cửa an toàn đã đóng và cảm biến quang hoạt động bình thường', correct: true },
      { key: 'B', zh: '先按下高速运行按钮试机', vi: 'Nhấn nút chạy tốc độ cao để thử máy trước' },
      { key: 'C', zh: '把纱线张力调到最大值', vi: 'Điều chỉnh lực căng sợi lên mức tối đa' },
      { key: 'D', zh: '让机台空转 30 分钟', vi: 'Cho máy chạy không tải 30 phút' },
    ],
    analysisZh: '开机前必须确认安全门与光栅，任何人不得绕过安全联锁。',
    analysisVi: 'Phải xác nhận cửa an toàn và cảm biến quang, không ai được bỏ qua khóa liên động an toàn.',
  },
  {
    code: 'Q-2026-0002',
    type: 'SINGLE_CHOICE',
    contentZh: '发现鞋面出现连续 3 处漏针，正确的处理顺序是？',
    contentVi: 'Phát hiện 3 chỗ lỗi bỏ mũi liên tiếp trên thân giày, trình tự xử lý đúng là?',
    score: 5,
    options: [
      { key: 'A', zh: '继续生产到换班再上报', vi: 'Tiếp tục sản xuất đến khi đổi ca rồi báo cáo' },
      { key: 'B', zh: '立即停机 → 挂不良标识 → 通知班组长', vi: 'Dừng máy ngay → treo thẻ hàng lỗi → báo tổ trưởng', correct: true },
      { key: 'C', zh: '自行调整参数后继续生产', vi: 'Tự điều chỉnh thông số rồi tiếp tục sản xuất' },
      { key: 'D', zh: '把不良品混入良品箱', vi: 'Đưa hàng lỗi lẫn vào thùng hàng tốt' },
    ],
    analysisZh: '连续不良必须停机并标识隔离，由班组长判断是否调机。',
    analysisVi: 'Lỗi liên tiếp phải dừng máy và dán nhãn cách ly, tổ trưởng quyết định chỉnh máy.',
  },
  {
    code: 'Q-2026-0003',
    type: 'MULTIPLE_CHOICE',
    contentZh: '飞织车间上班期间的劳保穿戴要求包括哪些？',
    contentVi: 'Yêu cầu trang bị bảo hộ khi làm việc tại xưởng dệt Flyknit gồm những gì?',
    score: 8,
    options: [
      { key: 'A', zh: '佩戴防尘口罩', vi: 'Đeo khẩu trang chống bụi', correct: true },
      { key: 'B', zh: '穿防滑安全鞋', vi: 'Mang giày an toàn chống trượt', correct: true },
      { key: 'C', zh: '长发盘起并戴工作帽', vi: 'Buộc gọn tóc dài và đội mũ làm việc', correct: true },
      { key: 'D', zh: '佩戴饰品以便识别', vi: 'Đeo trang sức để dễ nhận diện' },
    ],
    analysisZh: '车间禁止佩戴戒指、手链等饰品，避免卷入机台。',
    analysisVi: 'Cấm đeo nhẫn, vòng tay trong xưởng để tránh bị cuốn vào máy.',
  },
  {
    code: 'Q-2026-0004',
    type: 'MULTIPLE_CHOICE',
    contentZh: '以下哪些属于飞织鞋面常见的不良类型？',
    contentVi: 'Những loại lỗi nào sau đây thường gặp trên thân giày dệt Flyknit?',
    score: 8,
    options: [
      { key: 'A', zh: '漏针 / 断纱', vi: 'Bỏ mũi / đứt sợi', correct: true },
      { key: 'B', zh: '污渍', vi: 'Vết bẩn', correct: true },
      { key: 'C', zh: '尺寸超差', vi: 'Sai kích thước', correct: true },
      { key: 'D', zh: '鞋盒印刷偏色', vi: 'Hộp giày in lệch màu' },
    ],
    analysisZh: '鞋盒印刷属于包装工序，不属于鞋面不良。',
    analysisVi: 'In hộp giày thuộc công đoạn đóng gói, không phải lỗi thân giày.',
  },
  {
    code: 'Q-2026-0005',
    type: 'TRUE_FALSE',
    contentZh: '为防止断纱，可以在机台运行中用裸手清理纱线通道。',
    contentVi: 'Để tránh đứt sợi, có thể dùng tay trần dọn đường dẫn sợi khi máy đang chạy.',
    score: 5,
    options: [
      { key: 'A', zh: '正确', vi: 'Đúng', correct: false },
      { key: 'B', zh: '错误', vi: 'Sai', correct: true },
    ],
    analysisZh: '机台运行中严禁身体任何部位进入运动部件区域，必须先停机断电。',
    analysisVi: 'Nghiêm cấm đưa bất kỳ bộ phận cơ thể vào vùng chuyển động khi máy chạy, phải dừng và cắt điện trước.',
  },
  {
    code: 'Q-2026-0006',
    type: 'FILL_BLANK',
    contentZh: '发现机台异响时，第一步应立即______，第二步通知______。',
    contentVi: 'Khi phát hiện máy có tiếng kêu bất thường, bước một phải ______ ngay, bước hai báo cho ______.',
    score: 4,
    fillAnswers: ['停机', '班组长'],
    analysisZh: '异响属于设备异常信号，先停机再上报，不得自行拆机。',
    analysisVi: 'Tiếng kêu bất thường là tín hiệu thiết bị lỗi, dừng máy trước rồi báo cáo, không tự tháo máy.',
  },
  {
    code: 'Q-2026-0007',
    type: 'SHORT_ANSWER',
    contentZh: '简述你本岗位在换批号（换款）时的操作步骤与自查要点。',
    contentVi: 'Trình bày ngắn gọn các bước thao tác và điểm tự kiểm tra khi đổi lô (đổi mã hàng) tại vị trí của bạn.',
    score: 10,
    answerZh: '1) 按工单核对款号、颜色、纱线批次；2) 清空机台余料并清洁；3) 导入新款程序并核对参数；4) 试织首件送检；5) 首件合格后批量生产并填写换款记录。',
    answerVi: '1) Đối chiếu mã hàng, màu, lô sợi theo lệnh sản xuất; 2) Dọn sạch nguyên liệu còn lại và vệ sinh máy; 3) Nạp chương trình mới và kiểm tra thông số; 4) Dệt mẫu đầu tiên gửi kiểm; 5) Đạt mới sản xuất hàng loạt và ghi biên bản đổi mã.',
    analysisZh: '评分要点：是否核对首件、是否清机、是否留记录。',
    analysisVi: 'Điểm chấm: có kiểm tra mẫu đầu hay không, có vệ sinh máy hay không, có ghi chép hay không.',
  },
  {
    code: 'Q-2026-0008',
    type: 'PRACTICAL',
    contentZh: '实操：完成一次机台断纱后的接纱与复位操作。',
    contentVi: 'Thực hành: Thực hiện nối sợi và khôi phục trạng thái máy sau khi đứt sợi.',
    score: 20,
    rubrics: [
      { zh: '停机断电', vi: 'Dừng máy và cắt điện', score: 4, criteriaZh: '未断电即操作本项目不得分', criteriaVi: 'Không cắt điện mà thao tác thì mục này 0 điểm' },
      { zh: '接纱手法', vi: 'Thao tác nối sợi', score: 8, criteriaZh: '接头平整、无毛刺、张力合格', criteriaVi: 'Mối nối phẳng, không xơ, lực căng đạt' },
      { zh: '通道清洁', vi: 'Vệ sinh đường dẫn sợi', score: 4, criteriaZh: '无飞花、无异物残留', criteriaVi: 'Không còn bụi sợi, dị vật' },
      { zh: '试运行与首件确认', vi: 'Chạy thử và xác nhận mẫu đầu', score: 4, criteriaZh: '试运行 3 分钟后首件无漏针', criteriaVi: 'Chạy thử 3 phút, mẫu đầu không bỏ mũi' },
    ],
  },
  {
    code: 'Q-2026-0009',
    type: 'PRACTICAL',
    contentZh: '实操：按标准完成机台日常点检并填写点检表。',
    contentVi: 'Thực hành: Thực hiện kiểm tra máy hàng ngày theo tiêu chuẩn và ghi phiếu kiểm tra.',
    score: 30,
    rubrics: [
      { zh: '安全装置检查', vi: 'Kiểm tra thiết bị an toàn', score: 10, criteriaZh: '安全门、光栅、急停逐项确认', criteriaVi: 'Kiểm tra lần lượt cửa an toàn, cảm biến quang, nút dừng khẩn' },
      { zh: '润滑与清洁', vi: 'Bôi trơn và vệ sinh', score: 8, criteriaZh: '按点检表油位、清洁无积花', criteriaVi: 'Theo phiếu: mức dầu, vệ sinh không đọng xơ' },
      { zh: '参数核对', vi: 'Đối chiếu thông số', score: 7, criteriaZh: '速度、张力、花型与工单一致', criteriaVi: 'Tốc độ, lực căng, kiểu dệt khớp lệnh sản xuất' },
      { zh: '点检表填写', vi: 'Ghi phiếu kiểm tra', score: 5, criteriaZh: '字迹清晰、签名齐全、无漏项', criteriaVi: 'Chữ rõ, đủ chữ ký, không thiếu mục' },
    ],
  },
];

async function main(): Promise<void> {
  let created = 0;
  let skipped = 0;

  for (const seed of QUESTIONS) {
    const exists = await prisma.examQuestion.findUnique({
      where: { code: seed.code },
      select: { id: true },
    });
    if (exists) {
      skipped += 1;
      continue;
    }

    await prisma.examQuestion.create({
      data: {
        code: seed.code,
        type: seed.type,
        contentZh: seed.contentZh,
        contentVi: seed.contentVi,
        contentEn: seed.contentEn ?? null,
        score: seed.score,
        fillAnswers: seed.fillAnswers ? seed.fillAnswers.join('|') : null,
        answerZh: seed.answerZh ?? null,
        answerVi: seed.answerVi ?? null,
        analysisZh: seed.analysisZh ?? null,
        analysisVi: seed.analysisVi ?? null,
        options: seed.options
          ? {
              create: seed.options.map((item, index) => ({
                optionKey: item.key,
                textZh: item.zh,
                textVi: item.vi,
                textEn: item.en ?? null,
                isCorrect: Boolean(item.correct),
                sortOrder: index + 1,
              })),
            }
          : undefined,
        rubrics: seed.rubrics
          ? {
              create: seed.rubrics.map((item, index) => ({
                itemZh: item.zh,
                itemVi: item.vi,
                itemEn: item.en ?? null,
                maxScore: item.score,
                criteriaZh: item.criteriaZh ?? null,
                criteriaVi: item.criteriaVi ?? null,
                sortOrder: index + 1,
              })),
            }
          : undefined,
      },
    });
    created += 1;
  }

  const total = await prisma.examQuestion.count({ where: { deletedAt: null } });
  console.log(`[seed-exam-question] 新建 ${created} 道，跳过（已存在）${skipped} 道，题库现有 ${total} 道`);
}

main()
  .catch((error: unknown) => {
    console.error('[seed-exam-question] 失败：', error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });