import { PrismaClient, Role, StageStatus, VocabStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';

const prisma = new PrismaClient();

async function main() {
  const existingUsers = await prisma.user.count();
  if (existingUsers > 0) {
    console.log('[Seed] Database already seeded. Skipping.');
    return;
  }

  console.log('[Seed] Seeding HanyuAI PostgreSQL database...');
  const adminPasswordHash = await bcrypt.hash('admin123', 10);
  const passwordHash = await bcrypt.hash('123456', 10);

  // 1. Seed Users (1 Unique Admin + 11 Learners covering Beginner, HSK 2, HSK 3)
  const admin = await prisma.user.create({
    data: {
      email: 'admin',
      passwordHash: adminPasswordHash,
      name: 'Quản trị viên HanyuAI',
      role: Role.ADMIN,
      currentLevel: 'HSK 6',
      targetLevel: 'HSK 6',
      streak: 30,
      dailyGoalPct: 100
    }
  });

  const nam = await prisma.user.create({
    data: {
      email: 'namnam281205@gmail.com',
      passwordHash,
      name: 'Nguyễn Văn Nam',
      role: Role.LEARNER,
      currentLevel: 'HSK 2',
      targetLevel: 'HSK 3',
      streak: 12,
      dailyGoalPct: 78
    }
  });

  const minhAnh = await prisma.user.create({
    data: {
      email: 'minhanh@ictu.edu.vn',
      passwordHash,
      name: 'Trần Minh Anh',
      role: Role.LEARNER,
      currentLevel: 'Mới bắt đầu (HSK 0)',
      targetLevel: 'HSK 1',
      streak: 5,
      dailyGoalPct: 45
    }
  });

  const hoangLong = await prisma.user.create({
    data: {
      email: 'hoanglong@gmail.com',
      passwordHash,
      name: 'Lê Hoàng Long',
      role: Role.LEARNER,
      currentLevel: 'HSK 3',
      targetLevel: 'HSK 4',
      streak: 21,
      dailyGoalPct: 91
    }
  });

  const extraStudents = [
    { name: 'Vũ Thu Hà', email: 'student01@hanyuai.vn', cur: 'HSK 1', tgt: 'HSK 2', streak: 3, pct: 50, active: true },
    { name: 'Đỗ Quang Minh', email: 'student02@hanyuai.vn', cur: 'HSK 2', tgt: 'HSK 3', streak: 7, pct: 68, active: true },
    { name: 'Phạm Ngọc Lan', email: 'student03@hanyuai.vn', cur: 'Mới bắt đầu (HSK 0)', tgt: 'HSK 1', streak: 2, pct: 30, active: true },
    { name: 'Hoàng Gia Bảo', email: 'student04@hanyuai.vn', cur: 'HSK 3', tgt: 'HSK 4', streak: 15, pct: 85, active: true },
    { name: 'Nguyễn Thảo Vy', email: 'student05@hanyuai.vn', cur: 'HSK 1', tgt: 'HSK 2', streak: 9, pct: 72, active: true },
    { name: 'Bùi Đức Anh', email: 'student06@hanyuai.vn', cur: 'HSK 2', tgt: 'HSK 3', streak: 4, pct: 55, active: true },
    { name: 'Lý Hải Yến', email: 'student07@hanyuai.vn', cur: 'HSK 1', tgt: 'HSK 2', streak: 1, pct: 25, active: false },
    { name: 'Trịnh Quốc Việt', email: 'student08@hanyuai.vn', cur: 'HSK 3', tgt: 'HSK 4', streak: 11, pct: 80, active: true }
  ];

  for (const s of extraStudents) {
    await prisma.user.create({
      data: {
        email: s.email,
        passwordHash,
        name: s.name,
        role: Role.LEARNER,
        currentLevel: s.cur,
        targetLevel: s.tgt,
        streak: s.streak,
        dailyGoalPct: s.pct,
        isActive: s.active
      }
    });
  }

  // 2. Seed Vocabulary (30 words across HSK 1-3)
  const vocabData = [
    // HSK 1
    { hanzi: '你好', pinyin: 'nǐ hǎo', meaning: 'Xin chào', pos: 'Giao tiếp', hskLevel: 1, topic: 'Chào hỏi', exampleHanzi: '你好，请问你叫什么名字？', examplePinyin: 'Nǐ hǎo, qǐngwèn nǐ jiào shénme míngzi?', exampleVi: 'Xin chào, xin hỏi bạn tên là gì?' },
    { hanzi: '学习', pinyin: 'xuéxí', meaning: 'Học tập', pos: 'Động từ', hskLevel: 1, topic: 'Học tập', exampleHanzi: '我喜欢用AI辅助学习汉语。', examplePinyin: 'Wǒ xǐhuan yòng AI fǔzhù xuéxí Hànyǔ.', exampleVi: 'Tôi thích dùng AI hỗ trợ học tiếng Trung.' },
    { hanzi: '汉语', pinyin: 'Hànyǔ', meaning: 'Tiếng Hán / Tiếng Trung', pos: 'Danh từ', hskLevel: 1, topic: 'Học tập', exampleHanzi: '汉语的发音很有意思。', examplePinyin: 'Hànyǔ de fāyīn hěn yǒu yìsi.', exampleVi: 'Phát âm tiếng Trung rất thú vị.' },
    { hanzi: '朋友', pinyin: 'péngyou', meaning: 'Bạn bè', pos: 'Danh từ', hskLevel: 1, topic: 'Xã hội', exampleHanzi: '他是我的好朋友。', examplePinyin: 'Tā shì wǒ de hǎo péngyou.', exampleVi: 'Anh ấy là bạn tốt của tôi.' },
    { hanzi: '喜欢', pinyin: 'xǐhuan', meaning: 'Thích', pos: 'Động từ', hskLevel: 1, topic: 'Cảm xúc', exampleHanzi: '我很喜欢中国文化。', examplePinyin: 'Wǒ hěn xǐhuan Zhōngguó wénhuà.', exampleVi: 'Tôi rất thích văn hóa Trung Quốc.' },
    { hanzi: '谢谢', pinyin: 'xièxie', meaning: 'Cảm ơn', pos: 'Động từ', hskLevel: 1, topic: 'Chào hỏi', exampleHanzi: '谢谢你的帮助！', examplePinyin: 'Xièxie nǐ de bāngzhù!', exampleVi: 'Cảm ơn sự giúp đỡ của bạn!' },
    { hanzi: '学校', pinyin: 'xuéxiào', meaning: 'Trường học', pos: 'Danh từ', hskLevel: 1, topic: 'Trường học', exampleHanzi: '我每天早上七点去学校。', examplePinyin: 'Wǒ měitiān zǎoshang qī diǎn qù xuéxiào.', exampleVi: 'Mỗi sáng 7 giờ tôi đến trường.' },
    { hanzi: '老师', pinyin: 'lǎoshī', meaning: 'Giáo viên', pos: 'Danh từ', hskLevel: 1, topic: 'Trường học', exampleHanzi: '老师正在讲新语法。', examplePinyin: 'Lǎoshī zhèngzài jiǎng xīn yǔfǎ.', exampleVi: 'Thầy cô đang giảng ngữ pháp mới.' },
    { hanzi: '高兴', pinyin: 'gāoxìng', meaning: 'Vui vẻ', pos: 'Tính từ', hskLevel: 1, topic: 'Cảm xúc', exampleHanzi: '认识你我很高兴。', examplePinyin: 'Rènshi nǐ wǒ hěn gāoxìng.', exampleVi: 'Rất vui được làm quen với bạn.' },
    { hanzi: '工作', pinyin: 'gōngzuò', meaning: 'Công việc / Làm việc', pos: 'Danh/Động từ', hskLevel: 1, topic: 'Nghề nghiệp', exampleHanzi: '他在一家科技公司工作。', examplePinyin: 'Tā zài yì jiā kējì gōngsī gōngzuò.', exampleVi: 'Anh ấy làm việc tại một công ty công nghệ.' },
    // HSK 2
    { hanzi: '图书馆', pinyin: 'túshūguǎn', meaning: 'Thư viện', pos: 'Danh từ', hskLevel: 2, topic: 'Trường học', exampleHanzi: '我每天下午去图书馆复习。', examplePinyin: 'Wǒ měitiān xiàwǔ qù túshūguǎn fùxí.', exampleVi: 'Mỗi buổi chiều tôi đến thư viện ôn tập.' },
    { hanzi: '准备', pinyin: 'zhǔnbèi', meaning: 'Chuẩn bị', pos: 'Động từ', hskLevel: 2, topic: 'Sinh hoạt', exampleHanzi: '我正在准备下个月的HSK考试。', examplePinyin: 'Wǒ zhèngzài zhǔnbèi xià gè yuè de HSK kǎoshì.', exampleVi: 'Tôi đang chuẩn bị cho kỳ thi HSK tháng tới.' },
    { hanzi: '考试', pinyin: 'kǎoshì', meaning: 'Kỳ thi / Thi cử', pos: 'Danh/Động từ', hskLevel: 2, topic: 'Học tập', exampleHanzi: '明天的汉语考试不太难。', examplePinyin: 'Míngtiān de Hànyǔ kǎoshì bú tài nán.', exampleVi: 'Kỳ thi tiếng Trung ngày mai không quá khó.' },
    { hanzi: '暖和', pinyin: 'nuǎnhuo', meaning: 'Ấm áp', pos: 'Tính từ', hskLevel: 2, topic: 'Thời tiết', exampleHanzi: '今天比昨天暖和一点儿。', examplePinyin: 'Jīntiān bǐ zuótiān nuǎnhuo yìdiǎnr.', exampleVi: 'Hôm nay ấm hơn hôm qua một chút.' },
    { hanzi: '帮助', pinyin: 'bāngzhù', meaning: 'Giúp đỡ', pos: 'Động/Danh từ', hskLevel: 2, topic: 'Xã hội', exampleHanzi: 'AI助手对学习很有帮助。', examplePinyin: 'AI zhùshǒu duì xuéxí hěn yǒu bāngzhù.', exampleVi: 'Trợ lý AI rất có ích cho việc học.' },
    { hanzi: '问题', pinyin: 'wèntí', meaning: 'Câu hỏi / Vấn đề', pos: 'Danh từ', hskLevel: 2, topic: 'Học tập', exampleHanzi: '有问题可以随时问老师。', examplePinyin: 'Yǒu wèntí kěyǐ suíshí wèn lǎoshī.', exampleVi: 'Có thắc mắc có thể hỏi thầy cô bất cứ lúc nào.' },
    { hanzi: '休息', pinyin: 'xiūxi', meaning: 'Nghỉ ngơi', pos: 'Động từ', hskLevel: 2, topic: 'Sinh hoạt', exampleHanzi: '学习累了就休息一会儿吧。', examplePinyin: 'Xuéxí lèi le jiù xiūxi yíhuìr ba.', exampleVi: 'Học mệt rồi thì nghỉ ngơi một lát nhé.' },
    { hanzi: '运动', pinyin: 'yùndòng', meaning: 'Vận động / Thể thao', pos: 'Danh/Động từ', hskLevel: 2, topic: 'Sức khỏe', exampleHanzi: '周末我常和朋友去运动。', examplePinyin: 'Zhōumò wǒ cháng hé péngyou qù yùndòng.', exampleVi: 'Cuối tuần tôi thường đi tập thể thao cùng bạn.' },
    { hanzi: '介绍', pinyin: 'jièshào', meaning: 'Giới thiệu', pos: 'Động từ', hskLevel: 2, topic: 'Giao tiếp', exampleHanzi: '请用中文介绍一下你自己。', examplePinyin: 'Qǐng yòng Zhōngwén jièshào yíxià nǐ zìjǐ.', exampleVi: 'Xin hãy giới thiệu bản thân bằng tiếng Trung.' },
    { hanzi: '旅游', pinyin: 'lǚyóu', meaning: 'Du lịch', pos: 'Động từ', hskLevel: 2, topic: 'Du lịch', exampleHanzi: '我去过北京旅游两次。', examplePinyin: 'Wǒ qù guo Běijīng lǚyóu liǎng cì.', exampleVi: 'Tôi từng đi du lịch Bắc Kinh hai lần.' },
    // HSK 3
    { hanzi: '锻炼', pinyin: 'duànliàn', meaning: 'Rèn luyện, tập thể dục', pos: 'Động từ', hskLevel: 3, topic: 'Sức khỏe', exampleHanzi: '早上锻炼身体对健康很好。', examplePinyin: 'Zǎoshang duànliàn shēntǐ duì jiànkāng hěn hǎo.', exampleVi: 'Tập thể dục buổi sáng rất tốt cho sức khỏe.' },
    { hanzi: '环境', pinyin: 'huánjìng', meaning: 'Môi trường, hoàn cảnh', pos: 'Danh từ', hskLevel: 3, topic: 'Xã hội', exampleHanzi: '这里的学习环境非常安静。', examplePinyin: 'Zhèlǐ de xuéxí huánjìng fēicháng ānjìng.', exampleVi: 'Môi trường học tập ở đây vô cùng yên tĩnh.' },
    { hanzi: '文化', pinyin: 'wénhuà', meaning: 'Văn hóa', pos: 'Danh từ', hskLevel: 3, topic: 'Xã hội', exampleHanzi: '我对中国传统文化很感兴趣。', examplePinyin: 'Wǒ duì Zhōngguó chuántǒng wénhuà hěn gǎn xìngqù.', exampleVi: 'Tôi rất hứng thú với văn hóa truyền thống Trung Quốc.' },
    { hanzi: '坚持', pinyin: 'jiānchí', meaning: 'Kiên trì', pos: 'Động từ', hskLevel: 3, topic: 'Thái độ', exampleHanzi: '每天坚持练习听力很重要。', examplePinyin: 'Měitiān jiānchí liànxí tīnglì hěn zhòngyào.', exampleVi: 'Mỗi ngày kiên trì luyện nghe rất quan trọng.' },
    { hanzi: '复习', pinyin: 'fùxí', meaning: 'Ôn tập', pos: 'Động từ', hskLevel: 3, topic: 'Học tập', exampleHanzi: '考试前我们需要认真复习。', examplePinyin: 'Kǎoshì qián wǒmen xūyào rènzhēn fùxí.', exampleVi: 'Trước kỳ thi chúng ta cần ôn tập chăm chỉ.' },
    { hanzi: '打算', pinyin: 'dǎsuàn', meaning: 'Dự định', pos: 'Động/Danh từ', hskLevel: 3, topic: 'Kế hoạch', exampleHanzi: '这个周末我打算去图书馆。', examplePinyin: 'Zhège zhōumò wǒ dǎsuàn qù túshūguǎn.', exampleVi: 'Cuối tuần này tôi dự định đi thư viện.' },
    { hanzi: '参加', pinyin: 'cānjiā', meaning: 'Tham gia', pos: 'Động từ', hskLevel: 3, topic: 'Hoạt động', exampleHanzi: '下个月我要参加HSK三级考试。', examplePinyin: 'Xià gè yuè wǒ yào cānjiā HSK sān jí kǎoshì.', exampleVi: 'Tháng sau tôi sẽ tham gia kỳ thi HSK cấp 3.' },
    { hanzi: '提高', pinyin: 'tígāo', meaning: 'Nâng cao, cải thiện', pos: 'Động từ', hskLevel: 3, topic: 'Học tập', exampleHanzi: '多和AI对话能快速提高口语。', examplePinyin: 'Duō hé AI duìhuà néng kuàisù tígāo kǒuyǔ.', exampleVi: 'Trò chuyện nhiều với AI giúp nâng cao khẩu ngữ nhanh chóng.' },
    { hanzi: '梦', pinyin: 'mèng', meaning: 'Giấc mơ, ước mơ', pos: 'Danh/Động từ', hskLevel: 3, topic: 'Cuộc sống', exampleHanzi: '每个人都有自己的梦想。', examplePinyin: 'Měi gè rén dōu yǒu zìjǐ de mèngxiǎng.', exampleVi: 'Mỗi người đều có ước mơ của riêng mình.' },
    { hanzi: '解决', pinyin: 'jiějué', meaning: 'Giải quyết', pos: 'Động từ', hskLevel: 3, topic: 'Công việc', exampleHanzi: '我们已经解决了这个问题。', examplePinyin: 'Wǒmen yǐjīng jiějué le zhège wèntí.', exampleVi: 'Chúng tôi đã giải quyết xong vấn đề này rồi.' }
  ];

  const createdVocabs = [];
  for (const v of vocabData) {
    createdVocabs.push(await prisma.vocabulary.create({ data: v }));
  }

  // Vocab progress for Nam (HSK 2)
  for (let i = 0; i < createdVocabs.length; i++) {
    const status = i < 14 ? VocabStatus.mastered : i < 22 ? VocabStatus.learning : VocabStatus.new;
    await prisma.userVocabProgress.create({
      data: { userId: nam.id, vocabId: createdVocabs[i].id, status, reviewCount: status === VocabStatus.mastered ? 4 : 1 }
    });
  }

  // Load remaining HSK 1-5 words from local dataset if present
  const hskJsonPath = path.resolve(__dirname, 'data', 'hsk1-5.json');
  if (fs.existsSync(hskJsonPath)) {
    const fullList = JSON.parse(fs.readFileSync(hskJsonPath, 'utf8')) as Array<{
      hanzi: string;
      pinyin: string;
      meaning: string;
      pos: string;
      hskLevel: number;
      topic: string;
      exampleHanzi: string;
      examplePinyin: string;
      exampleVi: string;
    }>;
    const seededHanzi = new Set(createdVocabs.map((v) => v.hanzi));
    const extraVocabs = fullList.filter((item) => !seededHanzi.has(item.hanzi));
    const BATCH_SIZE = 500;
    for (let i = 0; i < extraVocabs.length; i += BATCH_SIZE) {
      await prisma.vocabulary.createMany({ data: extraVocabs.slice(i, i + BATCH_SIZE) });
    }
    console.log(`[Seed] Loaded ${extraVocabs.length} additional HSK 1-5 words from data/hsk1-5.json.`);
  }

  // 3. Seed Grammar Lessons (5 lessons)
  const grammarData = [
    {
      slug: 'cau-chu-ba',
      title: 'Câu chữ 把 (Bǎ)',
      hskLevel: 3,
      summary: 'Nhấn mạnh sự tác động, xử lý làm thay đổi vị trí hoặc trạng thái của tân ngữ xác định.',
      formula: 'Chủ ngữ + 把 + Tân ngữ (xác định) + Động từ + Thành phần khác',
      notesJson: [
        'Tân ngữ sau 把 phải là đối tượng cụ thể, xác định (người nói và người nghe đều biết).',
        'Động từ phía sau KHÔNG được đứng một mình, phải đi kèm 了, 着, bổ ngữ kết quả hoặc xu hướng.',
        'Phó từ phủ định (没/不) hoặc động từ năng nguyện (想/要/可以) đặt TRƯỚC 把.'
      ],
      examplesJson: [
        { hanzi: '请把书放在桌子上。', pinyin: 'Qǐng bǎ shū fàng zài zhuōzi shàng.', vi: 'Xin hãy đặt quyển sách lên trên bàn.' },
        { hanzi: '我已经把今天的作业做完了。', pinyin: 'Wǒ yǐjīng bǎ jīntiān de zuòyè zuò wán le.', vi: 'Tôi đã làm xong bài tập hôm nay rồi.' },
        { hanzi: '他没把咖啡喝完。', pinyin: 'Tā méi bǎ kāfēi hē wán.', vi: 'Anh ấy chưa uống hết cà phê.' }
      ],
      quizzesJson: [
        {
          q: 'Chọn câu đúng ngữ pháp với cấu trúc 把:',
          options: ['A. 我把作业做。', 'B. 我把作业做完了。', 'C. 我做把作业完了。', 'D. 我把做完作业了。'],
          answer: 1,
          explain: 'Động từ sau 把 phải có thành phần bổ sung (bổ ngữ kết quả 完 + 了), nên "我把作业做完了。" là chính xác.'
        },
        {
          q: 'Vị trí đúng của phó từ phủ định 没 trong câu chữ 把 là:',
          options: ['A. 他把咖啡没喝完。', 'B. 他把没咖啡喝完。', 'C. 他没把咖啡喝完。', 'D. 没他把咖啡喝完。'],
          answer: 2,
          explain: 'Phó từ phủ định 没/不 luôn đứng TRƯỚC 把: 他没把咖啡喝完.'
        }
      ]
    },
    {
      slug: 'tro-tu-le',
      title: 'Trợ từ động thái 了 (Le)',
      hskLevel: 2,
      summary: 'Biểu thị hành động đã hoàn thành hoặc sự thay đổi trạng thái ở thời điểm nói.',
      formula: 'Chủ ngữ + Động từ + 了 (+ Tân ngữ)  |  Câu + 了 (thay đổi trạng thái)',
      notesJson: [
        'Không dùng 了 sau động từ khi phủ định bằng 没 (phải bỏ 了: 我没去).',
        'Khi hành động diễn ra thường xuyên trong quá khứ (thói quen), không dùng 了.'
      ],
      examplesJson: [
        { hanzi: '昨天我买了一本中文书。', pinyin: 'Zuótiān wǒ mǎi le yì běn Zhōngwén shū.', vi: 'Hôm qua tôi đã mua một quyển sách tiếng Trung.' },
        { hanzi: '天气冷了，多穿点儿衣服。', pinyin: 'Tiānqì lěng le, duō chuān diǎnr yīfu.', vi: 'Trời trở lạnh rồi, mặc thêm chút quần áo đi.' }
      ],
      quizzesJson: [
        {
          q: 'Câu phủ định của "我昨天买了苹果" là:',
          options: ['A. 我昨天没买了苹果。', 'B. 我昨天不买了苹果。', 'C. 我昨天没买苹果。', 'D. 我昨天买没苹果了。'],
          answer: 2,
          explain: 'Khi dùng 没 để phủ định hành động trong quá khứ, phải lược bỏ trợ từ 了 sau động từ.'
        },
        {
          q: 'Câu nào biểu thị sự thay đổi trạng thái?',
          options: ['A. 下雨了。', 'B. 我每天喝茶。', 'C. 他很高。', 'D. 这是图书馆。'],
          answer: 0,
          explain: '下雨了 (Trời mưa rồi) thể hiện sự chuyển đổi trạng thái thời tiết.'
        }
      ]
    },
    {
      slug: 'cau-so-sanh-bi',
      title: 'Câu so sánh hơn với 比 (Bǐ)',
      hskLevel: 2,
      summary: 'Dùng để so sánh mức độ tính chất giữa hai đối tượng A và B.',
      formula: 'A + 比 + B + Tính từ (+ 一点儿 / 得多 / 数量)',
      notesJson: [
        'KHÔNG dùng các phó từ chỉ mức độ như 很, 非常, 真 trực tiếp trước tính từ trong câu chữ 比.',
        'Muốn nhấn mạnh hơn nhiều, đặt 得多 hoặc 多了 ở SAU tính từ (Ví dụ: 大得多).'
      ],
      examplesJson: [
        { hanzi: '今天比昨天暖和一点儿。', pinyin: 'Jīntiān bǐ zuótiān nuǎnhuo yìdiǎnr.', vi: 'Hôm nay ấm áp hơn hôm qua một chút.' },
        { hanzi: '我的汉语比以前好多了。', pinyin: 'Wǒ de Hànyǔ bǐ yǐqián hǎo duō le.', vi: 'Tiếng Trung của tôi tốt hơn trước đây nhiều rồi.' }
      ],
      quizzesJson: [
        {
          q: 'Câu nào sau đây ĐÚNG ngữ pháp?',
          options: ['A. 哥哥比弟弟很高。', 'B. 哥哥比弟弟高得多。', 'C. 哥哥很比弟弟高。', 'D. 哥哥比弟弟非常高。'],
          answer: 1,
          explain: 'Không dùng 很/非常 trong câu chữ 比; để nhấn mạnh hơn nhiều ta đặt 得多 sau tính từ.'
        },
        {
          q: 'Dịch đúng câu: "Bắc Kinh lớn hơn Thượng Hải một chút."',
          options: ['A. 北京比上海一点儿大。', 'B. 北京比上海很大。', 'C. 北京比上海大一点儿。', 'D. 北京很大比上海。'],
          answer: 2,
          explain: 'Bổ ngữ mức độ (一点儿) luôn đặt sau tính từ.'
        }
      ]
    },
    {
      slug: 'yinwei-suoyi',
      title: 'Cặp liên từ 因为...所以... (Vì... Nên...)',
      hskLevel: 2,
      summary: 'Diễn đạt quan hệ nguyên nhân — kết quả giữa hai vế câu.',
      formula: '因为 + Nguyên nhân，所以 + Kết quả',
      notesJson: [
        'Có thể dùng cả cặp 因为...所以... hoặc lược bớt một trong hai từ.',
        'Khác với tiếng Việt, trong tiếng Trung không cần thêm chữ "mà" sau 所以.'
      ],
      examplesJson: [
        { hanzi: '因为明天有考试，所以今晚我要复习。', pinyin: 'Yīnwèi míngtiān yǒu kǎoshì, suǒyǐ jīnwǎn wǒ yào fùxí.', vi: 'Vì ngày mai có kỳ thi nên tối nay tôi phải ôn tập.' }
      ],
      quizzesJson: [
        {
          q: 'Chọn cặp từ điền đúng: _____下雨，_____我们不去公园了。',
          options: ['A. 虽然...但是...', 'B. 因为...所以...', 'C. 不但...而且...', 'D. 如果...就...'],
          answer: 1,
          explain: 'Vế trước là nguyên nhân (trời mưa), vế sau là kết quả (không đi công viên) → dùng 因为...所以...'
        }
      ]
    },
    {
      slug: 'bujin-erqie',
      title: 'Cấu trúc tăng tiến 不仅...而且... (Không chỉ... Mà còn...)',
      hskLevel: 3,
      summary: 'Dùng để bổ sung ý nâng cấp mức độ cho cùng một chủ ngữ hoặc hai chủ ngữ.',
      formula: 'Chủ ngữ + 不仅 + A，而且 + B',
      notesJson: [
        'Khi hai vế có cùng chủ ngữ, 不仅 đặt SAU chủ ngữ (他不仅聪明，而且努力).',
        'Khi hai vế khác chủ ngữ, 不仅 đặt TRƯỚC chủ ngữ thứ nhất.'
      ],
      examplesJson: [
        { hanzi: '用AI学习不仅方便，而且非常高效。', pinyin: 'Yòng AI xuéxí bùjǐn fāngbiàn, érqiě fēicháng gāoxiào.', vi: 'Dùng AI học tập không chỉ tiện lợi mà còn rất hiệu quả.' }
      ],
      quizzesJson: [
        {
          q: 'Câu nào đặt đúng vị trí 不仅 khi cùng chủ ngữ 小王?',
          options: ['A. 不仅小王会说汉语，而且会写汉字。', 'B. 小王不仅会说汉语，而且会写汉字。', 'C. 小王会不仅说汉语，而且会写汉字。', 'D. 小王会说不仅汉语，而且写汉字。'],
          answer: 1,
          explain: 'Cùng một chủ ngữ 小王 nên đặt 不仅 ở sau chủ ngữ.'
        }
      ]
    }
  ];

  const createdGrammar = [];
  for (const g of grammarData) {
    createdGrammar.push(await prisma.grammarLesson.create({ data: g }));
  }

  await prisma.userGrammarProgress.create({
    data: { userId: nam.id, lessonId: createdGrammar[0].id, completed: true, score: 2 }
  });

  // Load 409 official HSK 3.0 (2025) grammar lessons if local dataset exists
  const hskGrammarPath = path.resolve(__dirname, 'data', 'hsk1-5-grammar.json');
  if (fs.existsSync(hskGrammarPath)) {
    const grammarList = JSON.parse(fs.readFileSync(hskGrammarPath, 'utf8')) as Array<{
      slug: string;
      title: string;
      hskLevel: number;
      summary: string;
      formula: string;
      notesJson: string[];
      examplesJson: Array<{ hanzi: string; pinyin: string; vi: string }>;
      quizzesJson: Array<{ q: string; options: string[]; answer: number; explain: string }>;
    }>;
    await prisma.grammarLesson.createMany({
      data: grammarList,
      skipDuplicates: true
    });
    console.log(`[Seed] Loaded ${grammarList.length} HSK 3.0 (2025) grammar points from data/hsk1-5-grammar.json.`);
  }

  // 4. Listening, Reading & Writing Prompts
  await prisma.listeningExercise.createMany({
    data: [
      {
        title: '周末的学习计划 (Kế hoạch học tập cuối tuần)',
        hskLevel: 2,
        audioText: '这个周末我打算去图书馆复习汉语。因为下个月我要参加HSK三级考试，所以每天都坚持练习听力和阅读。',
        pinyin: 'Zhège zhōumò wǒ dǎsuàn qù túshūguǎn fùxí Hànyǔ. Yīnwèi xià gè yuè wǒ yào cānjiā HSK sān jí kǎoshì, suǒyǐ měitiān dōu jiānchí liànxí tīnglì hé yuèdú.',
        translation: 'Cuối tuần này tôi dự định đến thư viện ôn tiếng Trung. Vì tháng sau tôi tham gia kỳ thi HSK cấp 3 nên mỗi ngày đều kiên trì luyện nghe và đọc.',
        questionsJson: [
          { q: '1. Người nói dự định đi đâu vào cuối tuần?', options: ['Đi siêu thị', 'Đến thư viện ôn tiếng Trung', 'Đi xem phim'], answer: 1 },
          { q: '2. Vì sao người nói luyện nghe và đọc mỗi ngày?', options: ['Chuẩn bị thi HSK cấp 3', 'Làm bài tập nhóm', 'Đi du lịch'], answer: 0 }
        ]
      },
      {
        title: '早上锻炼身体 (Tập thể dục buổi sáng)',
        hskLevel: 3,
        audioText: '每天早上六点半我去公园锻炼身体。这里的环境非常安静，空气也很新鲜。',
        pinyin: 'Měitiān zǎoshang liù diǎn bàn wǒ qù gōngyuán duànliàn shēntǐ. Zhèlǐ de huánjìng fēicháng ānjìng, kōngqì yě hěn xīnxiān.',
        translation: 'Mỗi sáng 6 rưỡi tôi đến công viên tập thể dục. Môi trường ở đây vô cùng yên tĩnh, không khí cũng rất trong lành.',
        questionsJson: [
          { q: '1. Người nói đi công viên lúc mấy giờ?', options: ['6:00 sáng', '6:30 sáng', '7:30 sáng'], answer: 1 },
          { q: '2. Môi trường ở công viên thế nào?', options: ['Rất ồn ào', 'Vô cùng yên tĩnh', 'Rất nóng'], answer: 1 }
        ]
      }
    ]
  });

  await prisma.readingExercise.createMany({
    data: [
      {
        title: '周末的学习计划 (Kế hoạch học tập cuối tuần)',
        hskLevel: 2,
        paragraphsJson: [
          {
            tokens: [
              { hanzi: '这个', pinyin: 'zhège', lookup: { mean: 'này, cái này', pos: 'Đại từ' } },
              { hanzi: '周末', pinyin: 'zhōumò', lookup: { mean: 'cuối tuần', pos: 'Danh từ' } },
              { hanzi: '我', pinyin: 'wǒ', lookup: null },
              { hanzi: '打算', pinyin: 'dǎsuàn', lookup: { mean: 'dự định, tính toán', pos: 'Động từ' } },
              { hanzi: '去', pinyin: 'qù', lookup: null },
              { hanzi: '图书馆', pinyin: 'túshūguǎn', lookup: { mean: 'thư viện', pos: 'Danh từ' } },
              { hanzi: '复习', pinyin: 'fùxí', lookup: { mean: 'ôn tập', pos: 'Động từ' } },
              { hanzi: '汉语。', pinyin: 'Hànyǔ.', lookup: { mean: 'tiếng Hán / tiếng Trung', pos: 'Danh từ' } }
            ]
          },
          {
            tokens: [
              { hanzi: '因为', pinyin: 'yīnwèi', lookup: { mean: 'bởi vì', pos: 'Liên từ' } },
              { hanzi: '下个月', pinyin: 'xià gè yuè', lookup: null },
              { hanzi: '我要', pinyin: 'wǒ yào', lookup: null },
              { hanzi: '参加', pinyin: 'cānjiā', lookup: { mean: 'tham gia', pos: 'Động từ' } },
              { hanzi: 'HSK三级', pinyin: 'HSK sān jí', lookup: null },
              { hanzi: '考试，', pinyin: 'kǎoshì,', lookup: { mean: 'kỳ thi', pos: 'Danh từ' } },
              { hanzi: '所以', pinyin: 'suǒyǐ', lookup: { mean: 'cho nên', pos: 'Liên từ' } },
              { hanzi: '每天', pinyin: 'měitiān', lookup: null },
              { hanzi: '坚持', pinyin: 'jiānchí', lookup: { mean: 'kiên trì', pos: 'Động từ' } },
              { hanzi: '练习', pinyin: 'liànxí', lookup: { mean: 'luyện tập', pos: 'Động từ' } },
              { hanzi: '听力和阅读。', pinyin: 'tīnglì hé yuèdú.', lookup: { mean: 'nghe và đọc hiểu', pos: 'Danh từ' } }
            ]
          }
        ],
        questionsJson: [
          { q: '1. Người viết dự định làm gì vào cuối tuần này?', options: ['Đi xem phim với bạn', 'Đến thư viện ôn tập tiếng Trung', 'Ở nhà ngủ nướng', 'Đi du lịch Bắc Kinh'], answer: 1 },
          { q: '2. Vì sao người viết kiên trì luyện nghe và đọc mỗi ngày?', options: ['Vì tháng sau thi HSK cấp 3', 'Vì giáo viên bắt buộc', 'Vì muốn đi làm thêm', 'Vì sắp tốt nghiệp đại học'], answer: 0 }
        ]
      }
    ]
  });

  const prompt1 = await prisma.writingPrompt.create({
    data: {
      title: 'Hoạt động học tập cuối tuần',
      hskLevel: 2,
      instruction: 'Viết 3–5 câu bằng tiếng Trung kể về hoạt động cuối tuần của bạn (gợi ý dùng 把 hoặc 因为...所以...).',
      sampleHint: '这个周末我去图书馆学习汉语。我把今天的作业做完了，然后练习听力和阅读。'
    }
  });

  await prisma.writingPrompt.create({
    data: {
      title: 'Chia sẻ lợi ích của việc học với AI',
      hskLevel: 3,
      instruction: 'Viết đoạn văn 4–6 câu nói về trải nghiệm dùng AI học tiếng Trung (gợi ý dùng 不仅...而且...).',
      sampleHint: '用AI学习汉语不仅方便而且很高效，它能帮我解决很多语法问题。'
    }
  });

  // Load full HSK 1-5 Skills dataset if present
  const hskSkillsPath = path.resolve(__dirname, 'data', 'hsk1-5-skills.json');
  if (fs.existsSync(hskSkillsPath)) {
    const skillsData = JSON.parse(fs.readFileSync(hskSkillsPath, 'utf8')) as {
      listening?: Array<{ title: string; hskLevel: number; audioText: string; pinyin: string; translation: string; questionsJson: any }>;
      reading?: Array<{ title: string; hskLevel: number; paragraphsJson: any; questionsJson: any }>;
      writing?: Array<{ title: string; hskLevel: number; instruction: string; sampleHint: string }>;
    };
    const seededReadingTitles = new Set(['周末的学习计划 (Kế hoạch học tập cuối tuần)']);
    const seededWritingTitles = new Set(['Hoạt động học tập cuối tuần', 'Chia sẻ lợi ích của việc học với AI']);

    if (skillsData.listening?.length) {
      await prisma.listeningExercise.createMany({ data: skillsData.listening });
    }
    const extraReadings = (skillsData.reading || []).filter((r) => !seededReadingTitles.has(r.title));
    if (extraReadings.length) {
      await prisma.readingExercise.createMany({ data: extraReadings });
    }
    const extraWritings = (skillsData.writing || []).filter((w) => !seededWritingTitles.has(w.title));
    if (extraWritings.length) {
      await prisma.writingPrompt.createMany({ data: extraWritings });
    }
    console.log('[Seed] Loaded full HSK 1-5 Skills from data/hsk1-5-skills.json.');
  }

  await prisma.writingSubmission.create({
    data: {
      userId: nam.id,
      promptId: prompt1.id,
      inputMode: 'keyboard',
      content: '这个周末我去图书馆学习汉语。我把今天的作业做完，然后练习听力和阅读。我觉得汉语很有意思，但是语法有点难。',
      scoreOverall: 8.5,
      scoreGrammar: 8.0,
      scoreVocab: 9.0,
      scoreCoherence: 8.5,
      feedbackJson: {
        errors: [
          {
            original: '我把今天的作业做完',
            corrected: '我把今天的作业做完了',
            explain: 'Hành động đã hoàn thành nên sau bổ ngữ kết quả 完 cần thêm trợ từ 了.'
          }
        ],
        improvedVersion: '这个周末我去图书馆学习汉语。我先把今天的作业做完了，然后继续练习听力和阅读。虽然汉语的语法有点儿难，但是我觉得很有意思。'
      }
    }
  });

  // 5. Seed HSK Exams (HSK 1, HSK 2, HSK 3)
  const exam1 = await prisma.hskExam.create({
    data: {
      level: 1,
      title: 'Đề thi thử HSK Cấp 1 — Bộ đề chuẩn số 01',
      durationMin: 25,
      description: 'Kiểm tra từ vựng nền tảng, chào hỏi và nghe hiểu câu đơn HSK 1.',
      questions: {
        create: [
          { orderIndex: 1, part: 'Nghe hiểu', prompt: 'Nghe và chọn tình huống đúng:', audioText: '你好，请问你叫什么名字？', pinyin: 'Nǐ hǎo, qǐngwèn nǐ jiào shénme míngzi?', optionsJson: ['A. Hỏi tên khi làm quen', 'B. Hỏi giá tiền', 'C. Hỏi đường đi', 'D. Chào tạm biệt'], correctIndex: 0, explain: 'Câu hỏi "你叫什么名字？" dùng để hỏi tên.' },
          { orderIndex: 2, part: 'Đọc hiểu', prompt: 'Chọn từ thích hợp: 我每天早上七点去_____。', optionsJson: ['A. 学校', 'B. 谢谢', 'C. 高兴', 'D. 喜欢'], correctIndex: 0, explain: '去学校 (đi học / đến trường) hợp ngữ cảnh nhất.' },
          { orderIndex: 3, part: 'Từ vựng', prompt: 'Từ "朋友" có nghĩa là gì?', optionsJson: ['A. Giáo viên', 'B. Bạn bè', 'C. Gia đình', 'D. Học sinh'], correctIndex: 1, explain: '朋友 (péngyou) nghĩa là bạn bè.' },
          { orderIndex: 4, part: 'Nghe hiểu', prompt: 'Nghe và chọn nghĩa đúng:', audioText: '认识你我很高兴。', pinyin: 'Rènshi nǐ wǒ hěn gāoxìng.', optionsJson: ['A. Rất vui được quen biết bạn', 'B. Tôi rất bận', 'C. Hẹn gặp lại ngày mai', 'D. Tôi đang ăn cơm'], correctIndex: 0, explain: '高兴 (gāoxìng) là vui vẻ.' },
          { orderIndex: 5, part: 'Đọc hiểu', prompt: 'Sắp xếp thành câu đúng: (1) 喜欢 (2) 我 (3) 汉语 (4) 学习', optionsJson: ['A. 2 - 1 - 4 - 3', 'B. 2 - 4 - 1 - 3', 'C. 1 - 2 - 3 - 4', 'D. 3 - 1 - 2 - 4'], correctIndex: 0, explain: '我喜欢学习汉语 (Tôi thích học tiếng Trung).' }
        ]
      }
    }
  });

  const exam2 = await prisma.hskExam.create({
    data: {
      level: 2,
      title: 'Đề thi thử HSK Cấp 2 — Bộ đề tổng hợp 02',
      durationMin: 30,
      description: 'Đánh giá tổng hợp Nghe hiểu, Câu chữ 把, Câu so sánh 比 và đọc đoạn ngắn HSK 2.',
      questions: {
        create: [
          { orderIndex: 1, part: 'Nghe hiểu', prompt: 'Nghe câu sau và chọn tình huống phù hợp nhất:', audioText: '我每天早上七点去学校。', pinyin: 'Wǒ měitiān zǎoshang qī diǎn qù xuéxiào.', optionsJson: ['A. Đi học lúc 7 giờ sáng', 'B. Đi làm lúc 8 giờ tối', 'C. Ăn trưa lúc 12 giờ', 'D. Về nhà lúc 5 giờ chiều'], correctIndex: 0, explain: '我每天早上七点去学校 = Mỗi sáng 7 giờ tôi đi học.' },
          { orderIndex: 2, part: 'Đọc hiểu', prompt: 'Chọn từ điền vào chỗ trống: 今天天气很_____，我们去公园散步吧。', optionsJson: ['A. 喝茶', 'B. 暖和', 'C. 电脑', 'D. 写字'], correctIndex: 1, explain: '暖和 (nuǎnhuo: ấm áp) miêu tả thời tiết.' },
          { orderIndex: 3, part: 'Ngữ pháp', prompt: 'Sắp xếp thành câu đúng: (1) 把  (2) 请  (3) 打开  (4) 窗户', optionsJson: ['A. 2 - 1 - 4 - 3', 'B. 1 - 2 - 3 - 4', 'C. 2 - 3 - 1 - 4', 'D. 4 - 1 - 2 - 3'], correctIndex: 0, explain: '请把窗户打开 (Xin hãy mở cửa sổ).' },
          { orderIndex: 4, part: 'Đọc hiểu', prompt: 'Đọc đoạn ngắn: "小王比小李高一点儿，但是小李跑得比小王快。" — Câu nào ĐÚNG?', optionsJson: ['A. 小李比小王高', 'B. 小王跑得更快', 'C. 小李跑得比小王快', 'D. 两个人一样高'], correctIndex: 2, explain: 'Vế sau nói rõ 小李跑得比小王快 (Tiểu Lý chạy nhanh hơn Tiểu Vương).' },
          { orderIndex: 5, part: 'Từ vựng', prompt: 'Từ nào có nghĩa là "Thư viện"?', optionsJson: ['A. 博物馆', 'B. 图书馆', 'C. 体育馆', 'D. 电影院'], correctIndex: 1, explain: '图书馆 (túshūguǎn) là Thư viện.' },
          { orderIndex: 6, part: 'Ngữ pháp', prompt: 'Chọn câu phủ định ĐÚNG của câu chữ 把:', optionsJson: ['A. 他把咖啡没喝完。', 'B. 他没把咖啡喝完。', 'C. 他把没咖啡喝完。', 'D. 他没喝把咖啡完。'], correctIndex: 1, explain: 'Phó từ phủ định 没 luôn đặt TRƯỚC 把.' }
        ]
      }
    }
  });

  await prisma.hskExam.create({
    data: {
      level: 3,
      title: 'Đề thi thử HSK Cấp 3 — Ôn luyện trọng điểm',
      durationMin: 35,
      description: 'Tập trung câu phức 不仅...而且, từ vựng môi trường/sức khỏe và đọc hiểu HSK 3.',
      questions: {
        create: [
          { orderIndex: 1, part: 'Nghe hiểu', prompt: 'Nghe và chọn đáp án đúng:', audioText: '这里的学习环境非常安静，我很喜欢在图书馆复习。', pinyin: 'Zhèlǐ de xuéxí huánjìng fēicháng ānjìng, wǒ hěn xǐhuan zài túshūguǎn fùxí.', optionsJson: ['A. Môi trường học rất yên tĩnh', 'B. Thư viện đóng cửa rồi', 'C. Ở đây rất ồn ào', 'D. Tôi không thích ôn bài'], correctIndex: 0, explain: '环境非常安静 = môi trường vô cùng yên tĩnh.' },
          { orderIndex: 2, part: 'Ngữ pháp', prompt: 'Hoàn thành câu: 用AI学习_____方便，_____很高效。', optionsJson: ['A. 虽然...但是...', 'B. 不仅...而且...', 'C. 因为...所以...', 'D. 如果...就...'], correctIndex: 1, explain: 'Ý bổ sung tăng tiến: không chỉ tiện lợi mà còn rất hiệu quả → 不仅...而且...' },
          { orderIndex: 3, part: 'Từ vựng', prompt: 'Từ "坚持" có nghĩa là:', optionsJson: ['A. Kiên trì', 'B. Chuẩn bị', 'C. Giải quyết', 'D. Tham gia'], correctIndex: 0, explain: '坚持 (jiānchí) là kiên trì.' },
          { orderIndex: 4, part: 'Đọc hiểu', prompt: 'Chọn từ điền đúng: 早上_____身体对健康很有帮助。', optionsJson: ['A. 锻炼', 'B. 参加', 'C. 解决', 'D. 介绍'], correctIndex: 0, explain: '锻炼身体 là rèn luyện thân thể / tập thể dục.' }
        ]
      }
    }
  });

  await prisma.examAttempt.create({
    data: {
      userId: nam.id,
      examId: exam2.id,
      score: 5,
      totalQuestions: 6,
      answersJson: { '1': 0, '2': 1, '3': 0, '4': 2, '5': 1, '6': 0 },
      durationSec: 620
    }
  });

  await prisma.examAttempt.create({
    data: {
      userId: nam.id,
      examId: exam1.id,
      score: 5,
      totalQuestions: 5,
      answersJson: { '1': 0, '2': 0, '3': 1, '4': 0, '5': 0 },
      durationSec: 410
    }
  });

  // Load full HSK 1-5 exam bank from local dataset if present (and upgrade the 3 initial seeded exams to FULL length)
  const hskExamsPath = path.resolve(__dirname, 'data', 'hsk1-5-exams.json');
  if (fs.existsSync(hskExamsPath)) {
    const existingSeedMap = new Map<string, number>([
      ['Đề thi thử HSK Cấp 1 — Bộ đề chuẩn số 01', exam1.id],
      ['Đề thi thử HSK Cấp 2 — Bộ đề tổng hợp 02', exam2.id]
    ]);
    const seededExam3 = await prisma.hskExam.findFirst({
      where: { title: 'Đề thi thử HSK Cấp 3 — Ôn luyện trọng điểm' },
      select: { id: true }
    });
    if (seededExam3) existingSeedMap.set('Đề thi thử HSK Cấp 3 — Ôn luyện trọng điểm', seededExam3.id);

    const fullExams = JSON.parse(fs.readFileSync(hskExamsPath, 'utf8')) as Array<{
      level: number;
      title: string;
      durationMin: number;
      description: string;
      questions: Array<{
        orderIndex: number;
        part: string;
        questionType?: string;
        prompt: string;
        audioText: string | null;
        audioUrl?: string | null;
        imageUrl?: string | null;
        pinyin: string | null;
        options: string[];
        optionImages?: Array<string | null> | null;
        correctIndex: number;
        answerText?: string | null;
        explain: string;
      }>;
    }>;

    let syncedExams = 0;
    for (const ex of fullExams) {
      if (!ex.questions?.length) continue;
      let targetExamId = existingSeedMap.get(ex.title);
      if (targetExamId) {
        await prisma.hskExam.update({
          where: { id: targetExamId },
          data: { durationMin: ex.durationMin, description: ex.description }
        });
        await prisma.hskQuestion.deleteMany({ where: { examId: targetExamId } });
      } else {
        const createdEx = await prisma.hskExam.create({
          data: {
            level: ex.level,
            title: ex.title,
            durationMin: ex.durationMin,
            description: ex.description
          }
        });
        targetExamId = createdEx.id;
        existingSeedMap.set(ex.title, targetExamId);
      }

      for (let i = 0; i < ex.questions.length; i += 100) {
        const slice = ex.questions.slice(i, i + 100);
        await prisma.hskQuestion.createMany({
          data: slice.map((q) => ({
            examId: targetExamId!,
            orderIndex: q.orderIndex,
            part: q.part,
            questionType: q.questionType || 'choice',
            prompt: q.prompt,
            audioText: q.audioText,
            audioUrl: q.audioUrl ?? null,
            imageUrl: q.imageUrl ?? null,
            pinyin: q.pinyin,
            optionsJson: q.options,
            optionImagesJson: q.optionImages ?? undefined,
            correctIndex: q.correctIndex,
            answerText: q.answerText ?? null,
            explain: q.explain
          }))
        });
      }
      syncedExams++;
    }
    console.log(`[Seed] Synced ${syncedExams} FULL HSK 1-5 exams from data/hsk1-5-exams.json.`);
  }

  // 6. Seed Personalized Roadmaps & Daily AI Checkin Logs for Beginner (minhAnh), HSK 2 (nam), HSK 3 (hoangLong)
  await prisma.roadmapStage.createMany({
    data: [
      // Beginner (Trần Minh Anh)
      { userId: minhAnh.id, orderIndex: 1, weekLabel: 'Tuần 1', title: 'Làm chủ Pinyin & 4 Thanh điệu chuẩn', status: StageStatus.done, aiReason: 'Đã hoàn thành tốt sau 3 buổi luyện phát âm đầu tiên.', lessonsJson: ['Bảng thanh mẫu & vận mẫu', 'Phân biệt thanh 2 (á) và thanh 3 (ǎ)', '20 chữ Hán tượng hình cơ bản'], targetScreen: '/vocab', ctaLabel: 'Ôn lại thẻ âm cơ bản' },
      { userId: minhAnh.id, orderIndex: 2, weekLabel: 'Tuần 2', title: 'Khắc phục cặp âm zh/ch/sh & Giao tiếp chào hỏi', status: StageStatus.active, aiReason: 'AI phát hiện trong hội thoại Ngày 4 bạn hay gõ nhầm "是 (shì)" thành "sì" và thiếu từ nối.', lessonsJson: ['Luyện nghe phân biệt zh/ch/sh', 'Mẫu câu hỏi tên, tuổi, quốc tịch', 'Đóng vai 3 phút chào hỏi cùng AI'], targetScreen: '/ai-tutor', ctaLabel: 'Vào nói chuyện ngay' },
      { userId: minhAnh.id, orderIndex: 3, weekLabel: 'Tuần 3', title: 'Từ vựng Số đếm, Thời gian & Gia đình (HSK 1)', status: StageStatus.upcoming, aiReason: 'Chuẩn bị vốn từ nền tảng trước khi ghép câu hỏi giờ và mua sắm.', lessonsJson: ['Flashcard 50 từ HSK 1', 'Cấu trúc 有 / 没有', 'Nghe hiểu câu ngắn tốc độ 0.75x'], targetScreen: '/vocab', ctaLabel: 'Xem trước từ vựng' },
      { userId: minhAnh.id, orderIndex: 4, weekLabel: 'Tuần 4', title: 'Viết nét cơ bản & Thi thử HSK 1 đầu tiên', status: StageStatus.upcoming, aiReason: 'Đánh giá tổng hợp 4 kỹ năng sau 1 tháng làm quen.', lessonsJson: ['Tập viết 8 nét cơ bản trên 米字格', 'Đề thi thử HSK 1', 'AI tổng kết năng lực lên HSK 2'], targetScreen: '/hsk', ctaLabel: 'Xem đề HSK 1' },

      // HSK 2 (Nguyễn Văn Nam)
      { userId: nam.id, orderIndex: 1, weekLabel: 'Tuần 1', title: 'Củng cố từ vựng Đời sống & Trường học (HSK 2)', status: StageStatus.done, aiReason: 'Đã vượt 85% bài kiểm tra Flashcard chủ đề Trường học.', lessonsJson: ['60 từ vựng Trường học & Giao thông', 'Trợ từ động thái 了 cơ bản', 'Mini-Quiz câu so sánh 比'], targetScreen: '/vocab', ctaLabel: 'Xem lại bộ thẻ' },
      { userId: nam.id, orderIndex: 2, weekLabel: 'Tuần 2', title: 'Khắc phục lỗi Câu chữ 把 & Phân biệt 了 / 过', status: StageStatus.active, aiReason: 'Trong hội thoại Ngày 11 & 12, bạn 2 lần đặt "没" sau "把" và dùng nhầm 了 thay cho 过.', lessonsJson: ['Lý thuyết + Mini-Quiz Câu chữ 把', 'Đóng vai kể chuyện cuối tuần với AI', 'Viết đoạn 3–5 câu (gõ phím hoặc vẽ tay)'], targetScreen: '/grammar', ctaLabel: 'Học bài Câu chữ 把' },
      { userId: nam.id, orderIndex: 3, weekLabel: 'Tuần 3', title: 'Tăng tốc Nghe hiểu & Đọc đoạn văn HSK 3', status: StageStatus.upcoming, aiReason: 'Điểm đọc hiểu hiện đạt 88%, cần kéo kỹ năng Nghe từ 65% lên 80%.', lessonsJson: ['Nghe hội thoại cuối tuần (tốc độ 1.0x)', 'Đọc hiểu tra từ trực tiếp', '100 từ vựng cốt lõi HSK 3'], targetScreen: '/skills', ctaLabel: 'Vào Phòng 4 Kỹ năng' },
      { userId: nam.id, orderIndex: 4, weekLabel: 'Tuần 4', title: 'Thi thử HSK 2 tổng hợp & Chạm ngưỡng HSK 3', status: StageStatus.upcoming, aiReason: 'Mục tiêu nâng điểm thi thử lên >= 270/300.', lessonsJson: ['Đề thi thử HSK Cấp 2', 'AI phân tích câu sai chuyên sâu', 'Đánh giá đủ điều kiện học HSK 3'], targetScreen: '/hsk', ctaLabel: 'Vào Phòng thi HSK' },

      // HSK 3 (Lê Hoàng Long)
      { userId: hoangLong.id, orderIndex: 1, weekLabel: 'Tuần 1', title: 'Hoàn tất 600 từ vựng HSK 3 & Từ gần nghĩa', status: StageStatus.done, aiReason: 'Đã thuộc 490/600 từ với tỷ lệ nhớ dài hạn 92%.', lessonsJson: ['Phân biệt từ gần nghĩa HSK 3', '110 từ vựng Công việc & Môi trường', 'Ôn nhanh Flashcard cấp tốc'], targetScreen: '/vocab', ctaLabel: 'Ôn nốt từ vựng' },
      { userId: hoangLong.id, orderIndex: 2, weekLabel: 'Tuần 2', title: 'Diễn đạt quan điểm bằng Câu phức (不仅...而且)', status: StageStatus.active, aiReason: 'AI nhận thấy hội thoại Ngày 19–21 của bạn thiên về câu ngắn, cần tăng liên từ học thuật.', lessonsJson: ['Cặp liên từ 不仅...而且 / 虽然...但是', 'Tranh luận 5 phút chủ đề Công nghệ với AI', 'Viết đoạn 120 chữ (gõ hoặc vẽ tay)'], targetScreen: '/skills', ctaLabel: 'Viết bài AI chấm' },
      { userId: hoangLong.id, orderIndex: 3, weekLabel: 'Tuần 3', title: 'Luyện Nghe tốc độ 1.25x & Đọc hiểu dài', status: StageStatus.upcoming, aiReason: 'Chuẩn bị cho phần nghe hội thoại dài của kỳ thi HSK 3–4.', lessonsJson: ['Nghe tin ngắn tốc độ 1.25x', 'Đọc hiểu tìm ý chính không dùng Pinyin', 'Ghi chú từ khóa trong bài đọc'], targetScreen: '/skills', ctaLabel: 'Luyện nghe 1.25x' },
      { userId: hoangLong.id, orderIndex: 4, weekLabel: 'Tuần 4', title: 'Đề thi chuẩn HSK 3 & Bước đệm HSK 4', status: StageStatus.upcoming, aiReason: 'Mục tiêu đạt >= 260/300 điểm HSK 3 chính thức.', lessonsJson: ['Làm trọn vẹn đề HSK 3', 'AI phân tích chiến thuật thời gian', 'Khởi động lộ trình 1200 từ HSK 4'], targetScreen: '/hsk', ctaLabel: 'Thử sức đề HSK 3' }
    ]
  });

  await prisma.dailyCheckinLog.createMany({
    data: [
      { userId: minhAnh.id, dayNumber: 5, topic: 'Chào hỏi & Sở thích', aiPromptHanzi: '你好！你叫什么名字？', aiPromptPinyin: 'Nǐ hǎo! Nǐ jiào shénme míngzi?', aiPromptVi: 'Chào bạn! Bạn tên là gì?', userResponse: '你好！我叫明英。', score: 7.5, issue: 'Nhầm nhẹ thanh 3 khi đọc 你好', correction: 'Luyện thêm biến điệu hai thanh 3 đi liền nhau', actionTaken: 'Tăng 10p nghe thanh điệu' },
      { userId: minhAnh.id, dayNumber: 4, topic: 'Làm quen bạn mới', aiPromptHanzi: '你是哪国人？', aiPromptPinyin: 'Nǐ shì nǎ guó rén?', aiPromptVi: 'Bạn là người nước nào?', userResponse: '我是越南人。', score: 7.2, issue: 'Hay nhầm zh/ch/sh khi gõ Pinyin', correction: 'Phân biệt âm uốn lưỡi shì (是) và sì (四)', actionTaken: 'Thêm bài luyện cặp âm zh/ch/sh' },

      { userId: nam.id, dayNumber: 12, topic: 'Kế hoạch cuối tuần', aiPromptHanzi: '这个周末你打算做什么？', aiPromptPinyin: 'Zhège zhōumò nǐ dǎsuàn zuò shénme?', aiPromptVi: 'Cuối tuần này bạn dự định làm gì?', userResponse: '我去图书馆。我把作业没做完。', score: 8.1, issue: 'Đặt sai vị trí phó từ phủ định 没 sau 把', correction: 'Phải đặt 没 trước 把: 我没把作业做完', actionTaken: 'Ghép bài Câu chữ 把 vào Tuần 2' },
      { userId: nam.id, dayNumber: 11, topic: 'Trải nghiệm du lịch', aiPromptHanzi: '你去过北京吗？', aiPromptPinyin: 'Nǐ qù guo Běijīng ma?', aiPromptVi: 'Bạn từng đến Bắc Kinh chưa?', userResponse: '我去了北京两次。', score: 7.8, issue: 'Nhầm 了 thay cho 过 khi nói trải nghiệm', correction: 'Dùng 我去过北京两次 (từng đi)', actionTaken: 'Gửi thẻ phân biệt 了 / 过' },
      { userId: nam.id, dayNumber: 10, topic: 'So sánh thời tiết', aiPromptHanzi: '今天天气怎么样？', aiPromptPinyin: 'Jīntiān tiānqì zěnmeyàng?', aiPromptVi: 'Thời tiết hôm nay thế nào?', userResponse: '今天比昨天暖和得多。', score: 9.0, issue: 'Dùng chuẩn câu 比 + 得多', correction: 'Phát huy giữ vững cấu trúc so sánh', actionTaken: 'Giảm tần suất ôn câu 比' },

      { userId: hoangLong.id, dayNumber: 21, topic: 'Thảo luận AI trong học tập', aiPromptHanzi: '你觉得用AI学习汉语有什么优点？', aiPromptPinyin: 'Nǐ juéde yòng AI xuéxí Hànyǔ yǒu shénme yōudiǎn?', aiPromptVi: 'Bạn thấy dùng AI học tiếng Trung có ưu điểm gì?', userResponse: '用AI学习很快，也很方便。', score: 9.1, issue: 'Câu đúng nhưng nên nâng cấp lên câu phức', correction: 'Dùng thêm 不仅...而且... để diễn đạt học thuật hơn', actionTaken: 'Gợi ý luyện 不仅...而且' }
    ]
  });

  // 7. Seed Chat Sessions & Study Activities
  const session1 = await prisma.chatSession.create({
    data: {
      userId: nam.id,
      title: 'Phân biệt 了 và 过 trong tiếng Trung',
      mode: 'qa',
      messages: {
        create: [
          { role: 'user', content: 'Thầy ơi, em hay bị nhầm giữa trợ từ 了 và 过 khi nói về quá khứ. Phân biệt giúp em với ạ!' },
          {
            role: 'assistant',
            hanzi: '我去了北京 vs 我去过北京',
            pinyin: 'Wǒ qù le Běijīng  |  Wǒ qù guo Běijīng',
            content: 'Cả hai đều nói về việc đã xảy ra, nhưng khác sắc thái:\n1. 了 (le): Nhấn mạnh hành động đã hoàn thành (我去了北京 — Tôi đã đi Bắc Kinh rồi).\n2. 过 (guo): Nhấn mạnh trải nghiệm / từng làm (我去过北京 — Tôi từng đến Bắc Kinh rồi).'
          }
        ]
      }
    }
  });

  await prisma.chatSession.create({
    data: {
      userId: nam.id,
      title: 'Luyện hội thoại: Gọi món ở nhà hàng',
      mode: 'roleplay',
      messages: {
        create: [
          {
            role: 'assistant',
            hanzi: '你好！请问几位？想点什么菜？',
            pinyin: 'Nǐ hǎo! Qǐngwèn jǐ wèi? Xiǎng diǎn shénme cài?',
            content: 'Chào bạn! Hôm nay chúng ta đóng vai ở nhà hàng Trung Quốc nhé. Bạn đi mấy người và muốn gọi món gì nào?'
          }
        ]
      }
    }
  });

  await prisma.studyActivity.createMany({
    data: [
      { userId: nam.id, title: 'Đề thi thử HSK Cấp 2 — Bộ 02', category: 'Thi HSK', scoreLabel: '5/6 đúng', minutesSpent: 20 },
      { userId: nam.id, title: 'Bài viết: Hoạt động cuối tuần', category: 'AI Chấm', scoreLabel: '8.5/10', minutesSpent: 15 },
      { userId: nam.id, title: 'Ngữ pháp: Câu chữ 把 (Bǎ)', category: 'Ngữ pháp', scoreLabel: '2/2 đúng', minutesSpent: 12 },
      { userId: nam.id, title: 'Flashcard Trường học (HSK 2)', category: 'Từ vựng', scoreLabel: '14 đã thuộc', minutesSpent: 18 }
    ]
  });

  console.log(`[Seed] Done! Admin=${admin.email}, Nam=${nam.email}, Session=${session1.id}`);
}

main()
  .catch((e) => {
    console.error('[Seed Error]', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
