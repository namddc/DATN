import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import path from 'path';
import { pinyin as toPinyin } from 'pinyin-pro';

const prisma = new PrismaClient();

interface VocabEntry {
  hanzi: string;
  pinyin: string;
  meaning: string;
  pos: string;
  hskLevel: number;
  exampleHanzi?: string;
  examplePinyin?: string;
  exampleVi?: string;
}

interface GrammarEntry {
  slug: string;
  title: string;
  hskLevel: number;
  summary: string;
  formula: string;
  examplesJson: Array<{ hanzi: string; pinyin: string; vi: string }>;
}

interface ExamEntry {
  level: number;
  title: string;
  questions: Array<{
    orderIndex: number;
    part: string;
    questionType?: string;
    prompt: string;
    audioText: string | null;
    audioUrl?: string | null;
    options: string[];
    correctIndex: number;
    answerText?: string | null;
    explain: string;
  }>;
}

interface SkillQuiz {
  q: string;
  options: string[];
  answer: number;
}

interface ListeningItemInput {
  title: string;
  hskLevel: number;
  audioText: string;
  audioUrl?: string | null;
  pinyin: string;
  translation: string;
  questionsJson: SkillQuiz[];
}

interface ReadingToken {
  hanzi: string;
  pinyin: string;
  lookup: { mean: string; pos: string } | null;
}

interface ReadingItemInput {
  title: string;
  hskLevel: number;
  paragraphsJson: Array<{ tokens: ReadingToken[] }>;
  questionsJson: SkillQuiz[];
}

interface WritingPromptInput {
  title: string;
  hskLevel: number;
  instruction: string;
  sampleHint: string;
}

interface SpeakingExerciseInput {
  id: number;
  hskLevel: number;
  taskType: string;
  title: string;
  promptHanzi: string;
  promptPinyin: string;
  promptVi: string;
  sampleAnswer: string;
  samplePinyin: string;
  sampleVi: string;
  tips: string;
}

interface No7zSkillSentence {
  id: string;
  hskLevel: number;
  topic: string;
  topicVi: string;
  chinese: string;
  pinyin: string;
  audioUrl: string | null;
  tokens: string[];
  grammarPoints: string[];
}

function makePinyin(text: string): string {
  return toPinyin(text.trim(), { toneType: 'symbol', type: 'string' })
    .replace(/\s+([,.;!?，。？！；：])/g, '$1')
    .trim();
}

function buildSegmentedParagraphs(
  rawParagraphs: string[],
  vocabMap: Map<string, VocabEntry>,
  extraGlossMap: Record<string, { mean: string; pos: string }>
): Array<{ tokens: ReadingToken[] }> {
  // Expected format per paragraph: words separated by spaces e.g. "我 每天 早上 七点 去 学校。"
  return rawParagraphs.map((para) => {
    const rawTokens = para.trim().split(/\s+/).filter(Boolean);
    const tokens: ReadingToken[] = rawTokens.map((tok) => {
      const bare = tok.replace(/[，。？！；：“”‘’（）()、,.?!;:]/g, '').trim();
      const extra = extraGlossMap[bare];
      const vHit = bare.length >= 2 ? vocabMap.get(bare) : undefined;
      const lookup = extra
        ? extra
        : vHit
        ? { mean: vHit.meaning, pos: vHit.pos }
        : null;
      return {
        hanzi: tok,
        pinyin: bare ? makePinyin(bare) : '',
        lookup
      };
    });
    return { tokens };
  });
}

const EXTRA_GLOSS: Record<string, { mean: string; pos: string }> = {
  打篮球: { mean: 'chơi bóng rổ', pos: 'Động từ' },
  坐地铁: { mean: 'đi tàu điện ngầm', pos: 'Động từ' },
  志愿者: { mean: 'tình nguyện viên', pos: 'Danh từ' },
  人工智能: { mean: 'trí tuệ nhân tạo (AI)', pos: 'Danh từ' },
  数字化: { mean: 'số hóa', pos: 'Động/Danh từ' },
  高效率: { mean: 'hiệu suất cao', pos: 'Danh từ' },
  环保: { mean: 'bảo vệ môi trường', pos: 'Tính/Danh từ' }
};

// ============================================================================
// 20 BÀI LUYỆN NGHE HIỂU CHUẨN (4 BÀI / CẤP HSK 1 -> HSK 5)
// ============================================================================
const RAW_LISTENING: Array<{
  title: string;
  hskLevel: number;
  audioText: string;
  translation: string;
  questionsJson: SkillQuiz[];
}> = [
  // --- HSK 1 ---
  {
    title: 'Làm quen & Giới thiệu bản thân (HSK 1)',
    hskLevel: 1,
    audioText: '你好！我叫小明，我是大学生。我今年二十岁，我喜欢学习汉语，也喜欢喝中国茶。认识你我很高兴！',
    translation: 'Xin chào! Tôi tên là Tiểu Minh, tôi là sinh viên đại học. Năm nay tôi 20 tuổi, tôi thích học tiếng Hán và cũng thích uống trà Trung Quốc. Rất vui được làm quen với bạn!',
    questionsJson: [
      { q: '1. Tiểu Minh là ai?', options: ['Giáo viên', 'Sinh viên đại học', 'Bác sĩ', 'Nhân viên công ty'], answer: 1 },
      { q: '2. Tiểu Minh thích đồ uống nào?', options: ['Cà phê', 'Nước ép táo', 'Trà Trung Quốc', 'Sữa tươi'], answer: 2 }
    ]
  },
  {
    title: 'Thời gian biểu buổi sáng (HSK 1)',
    hskLevel: 1,
    audioText: '我每天早上七点起床，七点半吃早饭。八点我和朋友一起坐公共汽车去学校。中午十二点我们在学校吃饭。',
    translation: 'Mỗi sáng tôi dậy lúc 7 giờ, 7 rưỡi ăn sáng. 8 giờ tôi cùng bạn đi xe buýt đến trường. 12 giờ trưa chúng tôi ăn cơm ở trường.',
    questionsJson: [
      { q: '1. Người nói đến trường bằng phương tiện gì?', options: ['Đi bộ', 'Xe đạp', 'Xe buýt', 'Taxi'], answer: 2 },
      { q: '2. Họ ăn cơm trưa ở đâu?', options: ['Ở nhà', 'Ở trường học', 'Ở nhà hàng', 'Ở siêu thị'], answer: 1 }
    ]
  },
  {
    title: 'Mua hoa quả ở cửa hàng (HSK 1)',
    hskLevel: 1,
    audioText: '今天星期六，妈妈去商店买水果。她买了五个苹果和三个西瓜，一共花了三十五块钱。水果非常新鲜。',
    translation: 'Hôm nay là thứ Bảy, mẹ đi cửa hàng mua hoa quả. Mẹ mua 5 quả táo và 3 quả dưa hấu, tổng cộng hết 35 tệ. Hoa quả rất tươi.',
    questionsJson: [
      { q: '1. Mẹ đi mua hoa quả vào thứ mấy?', options: ['Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật', 'Thứ Hai'], answer: 1 },
      { q: '2. Mẹ đã mua hết bao nhiêu tiền?', options: ['25 tệ', '30 tệ', '35 tệ', '45 tệ'], answer: 2 }
    ]
  },
  {
    title: 'Gia đình bốn người (HSK 1)',
    hskLevel: 1,
    audioText: '我家有四口人：爸爸、妈妈、姐姐和我。爸爸在医院工作，是医生。妈妈是老师，她在中学教英语。',
    translation: 'Nhà tôi có 4 người: bố, mẹ, chị gái và tôi. Bố làm việc ở bệnh viện, là bác sĩ. Mẹ là giáo viên, dạy tiếng Anh ở trường trung học.',
    questionsJson: [
      { q: '1. Bố của người nói làm nghề gì?', options: ['Giáo viên', 'Bác sĩ', 'Lái xe', 'Kỹ sư'], answer: 1 },
      { q: '2. Nhà người nói có mấy người?', options: ['3 người', '4 người', '5 người', '6 người'], answer: 1 }
    ]
  },

  // --- HSK 2 ---
  {
    title: 'Cuộc hẹn đi thư viện cuối tuần (HSK 2)',
    hskLevel: 2,
    audioText: '这个周末我打算去图书馆复习汉语。因为下个月我要参加HSK考试，所以每天都坚持练习听力和阅读。',
    translation: 'Cuối tuần này tôi dự định đến thư viện ôn tiếng Trung. Vì tháng sau tôi tham gia kỳ thi HSK nên mỗi ngày đều kiên trì luyện nghe và đọc.',
    questionsJson: [
      { q: '1. Người nói dự định đi đâu vào cuối tuần?', options: ['Đi siêu thị', 'Đến thư viện ôn tiếng Trung', 'Đi xem phim'], answer: 1 },
      { q: '2. Vì sao người nói luyện nghe và đọc mỗi ngày?', options: ['Chuẩn bị thi HSK tháng sau', 'Làm bài tập nhóm', 'Đi du lịch'], answer: 0 }
    ]
  },
  {
    title: 'Chuẩn bị chuyến du lịch Bắc Kinh (HSK 2)',
    hskLevel: 2,
    audioText: '下星期我要和姐姐一起坐火车去北京旅游。我们准备去长城和故宫看看，还要尝尝有名的北京烤鸭。',
    translation: 'Tuần sau tôi sẽ đi tàu hỏa đến Bắc Kinh du lịch cùng chị gái. Chúng tôi chuẩn bị đi thăm Vạn Lý Trường Thành và Cố Cung, còn muốn nếm thử vịt quay Bắc Kinh nổi tiếng.',
    questionsJson: [
      { q: '1. Họ đi Bắc Kinh bằng phương tiện gì?', options: ['Máy bay', 'Tàu hỏa', 'Xe khách', 'Ô tô riêng'], answer: 1 },
      { q: '2. Món ăn nào được nhắc tới trong đoạn hội thoại?', options: ['Mì bò', 'Vịt quay Bắc Kinh', 'Bánh bao', 'Lẩu'], answer: 1 }
    ]
  },
  {
    title: 'Thói quen tập thể dục buổi sáng (HSK 2)',
    hskLevel: 2,
    audioText: '医生说我最近太累了，应该多运动、早点儿休息。现在我每天早上跑步二十分钟，身体比以前健康多了。',
    translation: 'Bác sĩ nói gần đây tôi mệt quá rồi, nên vận động nhiều hơn và nghỉ ngơi sớm. Bây giờ mỗi sáng tôi chạy bộ 20 phút, sức khỏe tốt hơn trước nhiều.',
    questionsJson: [
      { q: '1. Bác sĩ khuyên người nói điều gì?', options: ['Uống thêm cà phê', 'Làm việc nhiều hơn', 'Vận động và nghỉ ngơi sớm', 'Đi khám lại'], answer: 2 },
      { q: '2. Mỗi sáng người nói chạy bộ bao lâu?', options: ['10 phút', '20 phút', '30 phút', '45 phút'], answer: 1 }
    ]
  },
  {
    title: 'Hỏi đường tới ga tàu điện ngầm (HSK 2)',
    hskLevel: 2,
    audioText: '请问，从这儿到地铁站怎么走？你一直往前走，大概五分钟就能看见一个大超市，地铁站就在超市左边。',
    translation: 'Xin hỏi, từ đây đến ga tàu điện ngầm đi như thế nào? Bạn cứ đi thẳng về phía trước, khoảng 5 phút sẽ thấy một siêu thị lớn, ga tàu điện ngầm nằm ngay bên trái siêu thị.',
    questionsJson: [
      { q: '1. Đi bộ từ đây tới siêu thị mất khoảng mấy phút?', options: ['2 phút', '5 phút', '15 phút', '20 phút'], answer: 1 },
      { q: '2. Ga tàu điện ngầm ở vị trí nào so với siêu thị?', options: ['Bên phải', 'Phía sau', 'Bên trái', 'Đối diện'], answer: 2 }
    ]
  },

  // --- HSK 3 ---
  {
    title: 'Trải nghiệm học tiếng Trung cùng AI (HSK 3)',
    hskLevel: 3,
    audioText: '以前我觉得记住汉字很难，经常写错。自从使用了人工智能学习软件以后，我不仅学会了正确的笔画顺序，而且口语水平也提高得很快。',
    translation: 'Trước đây tôi thấy nhớ chữ Hán rất khó, thường viết sai. Từ khi dùng phần mềm học với trí tuệ nhân tạo, tôi không chỉ học được thứ tự nét đúng mà trình độ khẩu ngữ cũng nâng cao rất nhanh.',
    questionsJson: [
      { q: '1. Trước đây người nói gặp khó khăn gì?', options: ['Không nghe kịp', 'Hay viết sai và khó nhớ chữ Hán', 'Thiếu thời gian', 'Không có giáo viên'], answer: 1 },
      { q: '2. Nhờ phần mềm AI, người nói tiến bộ ở mặt nào?', options: ['Thứ tự nét chữ và khẩu ngữ', 'Chỉ luyện nghe', 'Chỉ dịch văn bản', 'Chỉ làm đề thi'], answer: 0 }
    ]
  },
  {
    title: 'Giải quyết hiểu lầm trong công việc (HSK 3)',
    hskLevel: 3,
    audioText: '今天上午开会的时候，因为准备得不够认真，小李把重要的数据弄错了。好在同事们一起帮忙检查，下午就把问题解决了。',
    translation: 'Buổi họp sáng nay, vì chuẩn bị chưa đủ cẩn thận nên Tiểu Lý đã làm sai số liệu quan trọng. May nhờ các đồng nghiệp cùng giúp kiểm tra nên buổi chiều đã giải quyết xong vấn đề.',
    questionsJson: [
      { q: '1. Vì sao Tiểu Lý làm sai số liệu?', options: ['Do máy tính hỏng', 'Vì chuẩn bị chưa đủ cẩn thận', 'Vì đến muộn', 'Vì bị ốm'], answer: 1 },
      { q: '2. Vấn đề được giải quyết khi nào?', options: ['Ngay đầu giờ sáng', 'Vào buổi chiều cùng ngày', 'Ngày hôm sau', 'Cuối tuần'], answer: 1 }
    ]
  },
  {
    title: 'Mùa thu và sở thích leo núi (HSK 3)',
    hskLevel: 3,
    audioText: '秋天是一年中最舒服的季节，既不太冷也不太热。上个周末，我们班的同学一起去香山看红叶，大家拍了很多照片，玩儿得非常开心。',
    translation: 'Mùa thu là mùa dễ chịu nhất trong năm, vừa không quá lạnh cũng không quá nóng. Cuối tuần trước, cả lớp chúng tôi cùng đi Hương Sơn ngắm lá đỏ, mọi người chụp rất nhiều ảnh, chơi vô cùng vui vẻ.',
    questionsJson: [
      { q: '1. Vì sao người nói thích mùa thu nhất?', options: ['Vì có nhiều ngày nghỉ', 'Vì thời tiết không quá lạnh cũng không quá nóng', 'Vì giá vé rẻ', 'Vì ít mưa'], answer: 1 },
      { q: '2. Cuối tuần trước cả lớp đã đi đâu?', options: ['Đi biển', 'Đi bảo tàng', 'Đi Hương Sơn ngắm lá đỏ', 'Đi thư viện'], answer: 2 }
    ]
  },
  {
    title: 'Thay đổi thói quen sử dụng túi nhựa (HSK 3)',
    hskLevel: 3,
    audioText: '为了保护环境，现在越来越多的人去超市买东西时都会自己带布袋，尽量少用塑料袋。虽然刚开始有点儿不习惯，但坚持下去其实很方便。',
    translation: 'Để bảo vệ môi trường, hiện nay ngày càng nhiều người khi đi siêu thị mua sắm đều tự mang túi vải, cố gắng ít dùng túi ni-lông. Tuy lúc đầu hơi chưa quen nhưng kiên trì thực hiện thì thật ra rất tiện.',
    questionsJson: [
      { q: '1. Mọi người mang túi vải khi đi siêu thị nhằm mục đích gì?', options: ['Tiết kiệm tiền xe', 'Bảo vệ môi trường', 'Đựng được nhiều nước', 'Theo phong trào ảnh'], answer: 1 },
      { q: '2. Thái độ của người nói về việc dùng túi vải là gì?', options: ['Quá bất tiện', 'Không cần thiết', 'Quen rồi sẽ thấy rất tiện', 'Chỉ dùng mùa hè'], answer: 2 }
    ]
  },

  // --- HSK 4 ---
  {
    title: 'Ý nghĩa của việc đọc sách mỗi ngày (HSK 4)',
    hskLevel: 4,
    audioText: '在现代社会，人们每天都在手机上浏览各种短消息，很难静下心来读完一本书。其实，每天哪怕只抽出二十分钟认真阅读，也能积累丰富的知识，让思维变得更加深刻。',
    translation: 'Trong xã hội hiện đại, mọi người mỗi ngày đều lướt tin ngắn trên điện thoại, rất khó tĩnh tâm đọc hết một cuốn sách. Thực ra, mỗi ngày dù chỉ dành 20 phút đọc nghiêm túc cũng có thể tích lũy kiến thức phong phú và giúp tư duy sâu sắc hơn.',
    questionsJson: [
      { q: '1. Hiện nay vì sao nhiều người khó đọc hết một cuốn sách?', options: ['Sách quá đắt', 'Thói quen lướt tin ngắn trên điện thoại mỗi ngày', 'Không có thư viện', 'Chữ quá nhỏ'], answer: 1 },
      { q: '2. Tác giả khuyên mỗi ngày nên dành ít nhất bao nhiêu phút đọc sách?', options: ['5 phút', '20 phút', '60 phút', '120 phút'], answer: 1 }
    ]
  },
  {
    title: 'Quản lý thời gian & Lập kế hoạch công việc (HSK 4)',
    hskLevel: 4,
    audioText: '很多年轻人抱怨每天忙得连休息的时间都没有，但仔细分析就会发现，问题往往不在于任务太多，而在于缺乏合理的时间安排。把重要的事情按顺序写下来，效率就会立刻提高。',
    translation: 'Nhiều bạn trẻ phàn nàn mỗi ngày bận tới mức không có thời gian nghỉ, nhưng phân tích kỹ sẽ thấy vấn đề thường không nằm ở quá nhiều việc mà ở chỗ thiếu sắp xếp thời gian hợp lý. Viết ra những việc quan trọng theo thứ tự thì hiệu suất sẽ tăng ngay.',
    questionsJson: [
      { q: '1. Theo đoạn nghe, nguyên nhân chính khiến nhiều người luôn thấy bận là gì?', options: ['Lương thấp', 'Thiếu sắp xếp thời gian hợp lý', 'Làm việc ban đêm', 'Đi công tác nhiều'], answer: 1 },
      { q: '2. Giải pháp được gợi ý là gì?', options: ['Nghỉ việc', 'Nhờ đồng nghiệp làm hộ', 'Viết các việc quan trọng theo thứ tự ưu tiên', 'Làm thêm cuối tuần'], answer: 2 }
    ]
  },
  {
    title: 'Kinh nghiệm phỏng vấn xin việc (HSK 4)',
    hskLevel: 4,
    audioText: '参加面试时，除了专业能力以外，自信和礼貌同样非常关键。回答问题不需要太快，先听清楚面试官的要求，再条理清楚地表达自己的想法，往往能留下好印象。',
    translation: 'Khi tham gia phỏng vấn, ngoài năng lực chuyên môn thì sự tự tin và lễ phép cũng vô cùng then chốt. Trả lời câu hỏi không cần quá nhanh, hãy nghe rõ yêu cầu của nhà tuyển dụng trước rồi trình bày rành mạch ý kiến của mình, thường sẽ tạo ấn tượng tốt.',
    questionsJson: [
      { q: '1. Ngoài chuyên môn, yếu tố nào được nhấn mạnh khi phỏng vấn?', options: ['Trang phục đắt tiền', 'Sự tự tin và lễ phép', 'Nói thật nhanh', 'Kinh nghiệm du lịch'], answer: 1 },
      { q: '2. Khi trả lời câu hỏi phỏng vấn nên làm gì trước?', options: ['Nghe rõ yêu cầu rồi mới trình bày mạch lạc', 'Đọc thuộc bài mẫu', 'Hỏi lại mức lương ngay', 'Trả lời càng ngắn càng tốt'], answer: 0 }
    ]
  },
  {
    title: 'Giao tiếp và lắng nghe trong gia đình (HSK 4)',
    hskLevel: 4,
    audioText: '父母和孩子之间产生误会，很多时候是因为双方都只顾着表达自己的意见，而忽略了耐心倾听对方的感受。学会站在对方的角度思考问题，家庭关系自然会更加融洽。',
    translation: 'Cha mẹ và con cái nảy sinh hiểu lầm nhiều khi do cả hai bên chỉ lo bày tỏ ý kiến của mình mà bỏ qua việc kiên nhẫn lắng nghe cảm nhận của đối phương. Học cách đứng từ góc độ của người kia suy nghĩ, quan hệ gia đình tự nhiên sẽ hòa thuận hơn.',
    questionsJson: [
      { q: '1. Nguyên nhân dễ gây hiểu lầm giữa cha mẹ và con cái là gì?', options: ['Sống xa nhau', 'Chỉ lo nói ý mình mà thiếu kiên nhẫn lắng nghe', 'Khác sở thích ăn uống', 'Không có tiền tiêu vặt'], answer: 1 },
      { q: '2. Điều gì giúp gia đình hòa thuận hơn?', options: ['Đứng ở góc độ đối phương để thấu hiểu', 'Tránh nói chuyện với nhau', 'Luôn nghe theo bạn bè', 'Chuyển ra ở riêng'], answer: 0 }
    ]
  },

  // --- HSK 5 ---
  {
    title: 'Chuyển đổi số trong giáo dục đại học (HSK 5)',
    hskLevel: 5,
    audioText: '随着数字技术的不断发展，传统的课堂教学模式正在发生深刻的变革。在线课程和智能辅导系统不仅打破了时间和空间的限制，还能根据每位学生的掌握程度提供个性化的练习方案，从而显著提升学习成效。',
    translation: 'Cùng với sự phát triển không ngừng của công nghệ số, mô hình giảng dạy truyền thống đang trải qua biến đổi sâu sắc. Khóa học trực tuyến và hệ thống gia sư thông minh không chỉ phá vỡ giới hạn thời gian và không gian, mà còn dựa vào mức độ nắm vững của từng sinh viên để đưa ra phương án luyện tập cá nhân hóa, qua đó nâng cao rõ rệt hiệu quả học tập.',
    questionsJson: [
      { q: '1. Hệ thống gia sư thông minh mang lại lợi ích nổi bật nào?', options: ['Thay thế hoàn toàn trường học', 'Đề xuất lộ trình luyện tập cá nhân hóa theo năng lực', 'Miễn toàn bộ học phí', 'Chỉ dùng cho môn Toán'], answer: 1 },
      { q: '2. Công nghệ số đã phá vỡ giới hạn nào của lớp học truyền thống?', options: ['Giới hạn độ tuổi', 'Giới hạn ngôn ngữ', 'Giới hạn thời gian và không gian', 'Giới hạn số môn học'], answer: 2 }
    ]
  },
  {
    title: 'Giá trị của thất bại trên con đường trưởng thành (HSK 5)',
    hskLevel: 5,
    audioText: '人生中很少有人能够一帆风顺地实现理想。面对挫折时，消极逃避只会让人停滞不前；相反，把每一次失败当作宝贵的反馈，冷静总结经验并调整方向，才能真正走向成熟。',
    translation: 'Trong đời ít ai có thể thuận buồm xuôi gió đạt được lý tưởng. Khi đối mặt trắc trở, trốn tránh tiêu cực chỉ khiến con người dậm chân tại chỗ; trái lại, coi mỗi lần thất bại như phản hồi quý giá, bình tĩnh đúc kết kinh nghiệm và điều chỉnh hướng đi mới thực sự trưởng thành.',
    questionsJson: [
      { q: '1. Nếu trốn tránh tiêu cực khi gặp trắc trở thì kết quả ra sao?', options: ['Sẽ tự vượt qua', 'Chỉ khiến bản thân dậm chân tại chỗ', 'Được người khác giúp đỡ', 'Tìm được công việc tốt hơn'], answer: 1 },
      { q: '2. Thái độ đúng đắn trước thất bại theo bài nghe là gì?', options: ['Coi như phản hồi quý giá để rút kinh nghiệm và điều chỉnh hướng đi', 'Từ bỏ mục tiêu cũ ngay', 'Đổ lỗi cho hoàn cảnh', 'Không đặt mục tiêu nữa'], answer: 0 }
    ]
  },
  {
    title: 'Lối sống tối giản và bảo vệ tài nguyên (HSK 5)',
    hskLevel: 5,
    audioText: '近年来，“极简生活”逐渐受到都市青年的推崇。它并不是要求人们过苦行僧般的日子，而是鼓励大家减少不必要的物质消耗，把有限的精力投入到健康、家庭和自我提升等真正重要的事情上。',
    translation: 'Những năm gần đây, "lối sống tối giản" dần được giới trẻ đô thị ưa chuộng. Nó không yêu cầu con người sống khổ hạnh, mà khuyến khích giảm tiêu dùng vật chất không cần thiết, dồn tinh lực hữu hạn cho những điều thực sự quan trọng như sức khỏe, gia đình và phát triển bản thân.',
    questionsJson: [
      { q: '1. Lối sống tối giản được hiểu đúng là gì?', options: ['Sống khổ hạnh, không tiêu tiền', 'Giảm tiêu dùng dư thừa để tập trung vào sức khỏe, gia đình, phát triển bản thân', 'Không sử dụng internet', 'Chỉ mặc một màu áo'], answer: 1 },
      { q: '2. Nhóm đối tượng nào được nhắc đến đang ưa chuộng xu hướng này?', options: ['Người cao tuổi ở nông thôn', 'Học sinh tiểu học', 'Giới trẻ đô thị', 'Vận động viên chuyên nghiệp'], answer: 2 }
    ]
  },
  {
    title: 'Vai trò của tinh thần đồng đội trong nghiên cứu (HSK 5)',
    hskLevel: 5,
    audioText: '任何一项大型科研项目的成功，往往都离不开团队成员之间的密切配合。个人能力再突出，如果缺乏有效沟通与资源共享，也很难应对复杂的技术挑战。正所谓“众人拾柴火焰高”。',
    translation: 'Thành công của bất kỳ dự án nghiên cứu khoa học lớn nào thường không thể tách rời sự phối hợp chặt chẽ giữa các thành viên trong nhóm. Năng lực cá nhân có nổi trội đến đâu, nếu thiếu giao tiếp hiệu quả và chia sẻ tài nguyên cũng rất khó đối mặt các thách thức kỹ thuật phức tạp. Đúng như câu "nhiều người góp củi ngọn lửa mới cao".',
    questionsJson: [
      { q: '1. Thành công của dự án nghiên cứu lớn phụ thuộc chủ yếu vào điều gì?', options: ['Phòng thí nghiệm xa hoa', 'Sự phối hợp chặt chẽ, giao tiếp hiệu quả và chia sẻ tài nguyên', 'Chỉ cần một người giỏi nhất làm hết', 'Thời gian nghỉ dài'], answer: 1 },
      { q: '2. Câu thành ngữ "众人拾柴火焰高" nhấn mạnh ý nghĩa gì?', options: ['Sức mạnh của sự đoàn kết tập thể', 'Cách nhóm lửa khi đi cắm trại', 'Tầm quan trọng của năng lượng mặt trời', 'Cạnh tranh cá nhân'], answer: 0 }
    ]
  }
];

// ============================================================================
// 20 BÀI ĐỌC HIỂU + TRA TỪ TRỰC TIẾP (4 BÀI / CẤP HSK 1 -> HSK 5)
// ============================================================================
const RAW_READING: Array<{
  title: string;
  hskLevel: number;
  paragraphs: string[];
  questionsJson: SkillQuiz[];
}> = [
  // --- HSK 1 ---
  {
    title: 'Ngày học tập của Minh Anh (HSK 1)',
    hskLevel: 1,
    paragraphs: [
      '我 叫 明英，今年 十九岁。 我 每天 早上 七点 去 学校 学习 汉语。',
      '老师 对 我们 很 好，同学们 也 很 热情。 中午 我 和 朋友 一起 吃 中国菜，下午 回 家 复习 生词。'
    ],
    questionsJson: [
      { q: '1. Minh Anh năm nay bao nhiêu tuổi?', options: ['18 tuổi', '19 tuổi', '20 tuổi'], answer: 1 },
      { q: '2. Buổi chiều về nhà Minh Anh làm gì?', options: ['Xem tivi', 'Ngủ', 'Ôn tập từ mới'], answer: 2 }
    ]
  },
  {
    title: 'Quán trà gần trường học (HSK 1)',
    hskLevel: 1,
    paragraphs: [
      '学校 旁边 有 一 个 小 商店，里面 卖 水果、面包 和 茶。',
      '星期天 下午，我 常 和 朋友 去 那儿 喝茶、说话。 那里 的 东西 不 贵，环境 很 安静。'
    ],
    questionsJson: [
      { q: '1. Cửa hàng nhỏ nằm ở đâu?', options: ['Trong công viên', 'Bên cạnh trường học', 'Ở ga tàu'], answer: 1 },
      { q: '2. Chủ nhật người viết thường đến đó làm gì?', options: ['Mua quần áo', 'Uống trà và trò chuyện cùng bạn', 'Chơi bóng đá'], answer: 1 }
    ]
  },
  {
    title: 'Thời tiết bốn mùa ở Hà Nội (HSK 1)',
    hskLevel: 1,
    paragraphs: [
      '今天 天气 很 好，不 冷 也 不 热。 天上 有 几 朵 白云，风 很 小。',
      '我 爸爸 喜欢 下雨 的 日子，但是 我 更 喜欢 晴天，因为 晴天 可以 去 公园 散步。'
    ],
    questionsJson: [
      { q: '1. Thời tiết hôm nay như thế nào?', options: ['Rất lạnh', 'Quá nóng', 'Không lạnh cũng không nóng'], answer: 2 },
      { q: '2. Vì sao người viết thích ngày nắng?', options: ['Vì có thể đi dạo công viên', 'Vì không phải đi học', 'Vì uống nhiều nước'], answer: 0 }
    ]
  },
  {
    title: 'Bữa tối ấm cúng cùng gia đình (HSK 1)',
    hskLevel: 1,
    paragraphs: [
      '晚上 六点，爸爸 妈妈 都 回 家 了。 我们 一起 准备 晚饭。',
      '妈妈 做 了 米饭 和 鱼，爸爸 做 了 菜汤。 大家都 说 很好吃，非常 高兴。'
    ],
    questionsJson: [
      { q: '1. Bố mẹ về nhà lúc mấy giờ tối?', options: ['5 giờ', '6 giờ', '7 giờ'], answer: 1 },
      { q: '2. Ai đã nấu món canh rau?', options: ['Mẹ', 'Bố', 'Người viết'], answer: 1 }
    ]
  },

  // --- HSK 2 ---
  {
    title: '周末的学习计划 (Kế hoạch học tập cuối tuần)',
    hskLevel: 2,
    paragraphs: [
      '这个 周末 我 打算 去 图书馆 复习 汉语。',
      '因为 下个月 我 要 参加 HSK三级 考试， 所以 每天 坚持 练习 听力和阅读。'
    ],
    questionsJson: [
      { q: '1. Người viết dự định làm gì vào cuối tuần này?', options: ['Đi xem phim với bạn', 'Đến thư viện ôn tập tiếng Trung', 'Ở nhà ngủ nướng', 'Đi du lịch Bắc Kinh'], answer: 1 },
      { q: '2. Vì sao người viết kiên trì luyện nghe và đọc mỗi ngày?', options: ['Vì tháng sau thi HSK cấp 3', 'Vì giáo viên bắt buộc', 'Vì muốn đi làm thêm', 'Vì sắp tốt nghiệp đại học'], answer: 0 }
    ]
  },
  {
    title: 'Chú mèo nhỏ đáng yêu (HSK 2)',
    hskLevel: 2,
    paragraphs: [
      '我 姐姐 养 了 一 只 白色 的 小猫，名字 叫 小雪。 它 的 眼睛 又 大 又 亮。',
      '每天 早上 姐姐 去 上班 以前，都会 给 它 准备 水 和 鱼。 晚上 回 家 时，小雪 总是 在 门口 等 着 她。'
    ],
    questionsJson: [
      { q: '1. Chú mèo Tiểu Tuyết có đặc điểm gì?', options: ['Lông đen, mắt nhỏ', 'Lông trắng, mắt to và sáng', 'Rất lười ngủ'], answer: 1 },
      { q: '2. Buổi tối khi chị gái về nhà, Tiểu Tuyết thường làm gì?', options: ['Chạy ra ngoài sân', 'Đợi sẵn ở cửa', 'Ngủ trên ghế'], answer: 1 }
    ]
  },
  {
    title: 'Lần đầu tập nấu món Trung Hoa (HSK 2)',
    hskLevel: 2,
    paragraphs: [
      '以前 我 从来 没有 自己 做过饭，总是 在 外面 吃。',
      '上个 星期天，我 照着 网上的 教学 视频 学做 西红柿炒鸡蛋。 虽然 第一 次 有点儿 咸，但是 朋友 说 味道 还 不错。'
    ],
    questionsJson: [
      { q: '1. Người viết đã học nấu ăn bằng cách nào?', options: ['Học ở nhà hàng', 'Xem video hướng dẫn trên mạng', 'Nhờ đầu bếp dạy trực tiếp'], answer: 1 },
      { q: '2. Món trứng xào cà chua lần đầu nấu có vị thế nào?', options: ['Hơi mặn một chút nhưng hương vị khá ổn', 'Quá ngọt', 'Bị cháy'], answer: 0 }
    ]
  },
  {
    title: 'Đi tàu điện ngầm bảo vệ môi trường (HSK 2)',
    hskLevel: 2,
    paragraphs: [
      '从 我 家 到 公司 开车 要 四十 分钟，而且 早上 常常 堵车。',
      '所以 现在 我 每天 坐地铁 上班，只 需要 二十分钟 就 到 了，既 快 又 方便。'
    ],
    questionsJson: [
      { q: '1. Nếu đi ô tô từ nhà đến công ty mất bao lâu?', options: ['20 phút', '30 phút', '40 phút'], answer: 2 },
      { q: '2. Vì sao người viết chuyển sang đi tàu điện ngầm?', options: ['Vì không có bằng lái', 'Vì nhanh (20 phút) và không bị tắc đường', 'Vì tàu điện ngầm miễn phí'], answer: 1 }
    ]
  },

  // --- HSK 3 ---
  {
    title: 'Phương pháp ghi nhớ chữ Hán hiệu quả (HSK 3)',
    hskLevel: 3,
    paragraphs: [
      '学习 汉字 不能 只 靠 死记硬背，了解 偏旁部首 的 意义 会 让 记忆 变 得 轻松 很多。',
      '比如 看见 三点水（氵）的 汉字，我们 往往 能 猜到 它 和 水 有关，如“河、海、洗”。 坚持 按 部首 分类 复习，效果 非常 明显。'
    ],
    questionsJson: [
      { q: '1. Tác giả khuyên học chữ Hán bằng cách nào thay vì học vẹt?', options: ['Chỉ nghe audio', 'Hiểu ý nghĩa bộ thủ và ôn tập theo nhóm bộ thủ', 'Viết mỗi chữ 100 lần'], answer: 1 },
      { q: '2. Các chữ có bộ 氵 (ba chấm thủy) thường liên quan tới gì?', options: ['Cây cối', 'Nước', 'Lửa'], answer: 1 }
    ]
  },
  {
    title: 'Hoạt động tình nguyện cuối tuần (HSK 3)',
    hskLevel: 3,
    paragraphs: [
      '今年 春天，我们 大学 的 几十 名 同学 报名 参加 了 社区 志愿者 活动。',
      '每个 周六 上午，大家 一起 去 公园 捡垃圾、帮 老人 搬东西，或者 教 小朋友 画画儿。 虽然 忙 得 满头大汗，但是 心里 觉得 特别 快乐。'
    ],
    questionsJson: [
      { q: '1. Các sinh viên làm tình nguyện vào thời gian nào?', options: ['Sáng thứ Bảy hàng tuần', 'Chiều Chủ Nhật', 'Tối thứ Sáu'], answer: 0 },
      { q: '2. Cảm xúc của mọi người sau khi tham gia là gì?', options: ['Rất chán nản', 'Tuy mệt nhưng trong lòng vô cùng vui vẻ', 'Không muốn tham gia nữa'], answer: 1 }
    ]
  },
  {
    title: 'Cân bằng giữa học tập và giải trí (HSK 3)',
    hskLevel: 3,
    paragraphs: [
      '很多 学生 以为 每天 学习 十几 个 小时 就 一定 能 考出 好 成绩，其实 并 不 完全 是 这样。',
      '如果 长时间 不 休息，注意力 会 越来越 差。 合理 安排 打篮球、听音乐 的 时间，反而 能 让 大脑 保持 清晰。'
    ],
    questionsJson: [
      { q: '1. Học liên tục không nghỉ thời gian dài sẽ gây tác hại gì?', options: ['Mắt khỏe hơn', 'Khả năng tập trung ngày càng giảm', 'Ngủ ngon hơn'], answer: 1 },
      { q: '2. Việc kết hợp chơi bóng rổ, nghe nhạc hợp lý giúp ích gì?', options: ['Giúp đầu óc giữ được sự tỉnh táo', 'Tốn hết thời gian học', 'Quên hết từ mới'], answer: 0 }
    ]
  },
  {
    title: 'Văn hóa uống trà của người Trung Quốc (HSK 3)',
    hskLevel: 3,
    paragraphs: [
      '在 中国，喝茶 不仅 是 一 种 生活 习惯，而且 代表 着 热情 好客 的 礼貌。',
      '客人 来 家里 做客 时，主人 总会 先 泡 一 壶 好茶。 大家 一边 喝茶 一边 聊天，气氛 既 轻松 又 亲切。'
    ],
    questionsJson: [
      { q: '1. Khi có khách đến nhà, chủ nhà Trung Quốc thường làm gì đầu tiên?', options: ['Bật tivi', 'Pha một ấm trà ngon', 'Mời khách đi dạo'], answer: 1 },
      { q: '2. Việc uống trà thể hiện nét văn hóa gì?', options: ['Sự vội vã', 'Lòng nhiệt tình hiếu khách và lịch sự', 'Sở thích riêng của người trẻ'], answer: 1 }
    ]
  },

  // --- HSK 4 ---
  {
    title: 'Giá trị của việc tự lập sớm (HSK 4)',
    hskLevel: 4,
    paragraphs: [
      '大学 阶段 是 青年 学会 独立 生活 的 重要 时期。 离开 父母 独自 在 外 求学，不仅 需要 自己 管理 饮食 和 开支，还 要 面对 学业 与 社交 的 压力。',
      '尽管 最初 会 遇到 不少 困难，但 只要 勇敢 承担 责任、不断 总结 经验，这些 经历 终将 成为 人生 中 最 宝贵 的 财富。'
    ],
    questionsJson: [
      { q: '1. Sinh viên sống tự lập phải tự quản lý những gì?', options: ['Chỉ việc đi chơi', 'Ăn uống, chi tiêu, áp lực học tập và giao tiếp xã hội', 'Không cần quản lý gì'], answer: 1 },
      { q: '2. Theo tác giả, khó khăn ban đầu khi tự lập có ý nghĩa gì?', options: ['Nên bỏ học về nhà', 'Trở thành tài sản quý giá nhất của đời người nếu dám chịu trách nhiệm', 'Không giúp ích cho tương lai'], answer: 1 }
    ]
  },
  {
    title: 'Kỹ năng phản biện và tiếp nhận thông tin (HSK 4)',
    hskLevel: 4,
    paragraphs: [
      '互联网 为 我们 获取 知识 提供 了 极大 的 便利，但 同时 网上的 信息 也 真假 难辨。',
      '面对 一 条 引起 广泛 讨论 的 新闻，我们 不 应该 盲目 相信 或 立刻 转发，而 应当 查找 可靠 的 来源，培养 独立 思考 与 判断 的 能力。'
    ],
    questionsJson: [
      { q: '1. Hạn chế của thông tin trên Internet được nêu trong bài là gì?', options: ['Quá ít bài viết', 'Thật giả lẫn lộn khó phân biệt', 'Chỉ có tiếng Anh'], answer: 1 },
      { q: '2. Khi gặp tin nóng gây tranh cãi, thái độ đúng là gì?', options: ['Chia sẻ ngay lập tức', 'Tin tuyệt đối', 'Tìm nguồn tin cậy, rèn tư duy độc lập và phán đoán'], answer: 2 }
    ]
  },
  {
    title: 'Thái độ bình tĩnh trước áp lực (HSK 4)',
    hskLevel: 4,
    paragraphs: [
      '在 紧张 的 工作 节奏 中，几乎 每个 人 都 经历 过 焦虑。 然而，过度 担心 并 不能 改变 已经 发生 的 事实。',
      '聪明 的 做法 是 先 深呼吸 让 情绪 平静 下来，把 精力 集中 到 可控 的 步骤 上，一点 一滴 地 推动 事情 往 好的 方向 发展。'
    ],
    questionsJson: [
      { q: '1. Việc lo lắng thái quá có giúp ích gì không?', options: ['Không thể thay đổi sự thật đã xảy ra', 'Giải quyết xong ngay mọi việc', 'Tăng thu nhập'], answer: 0 },
      { q: '2. Cách xử lý thông minh được khuyên là gì?', options: ['Hoảng loạn bỏ cuộc', 'Bình tĩnh, tập trung sức vào các bước có thể kiểm soát', 'Trách móc đồng nghiệp'], answer: 1 }
    ]
  },
  {
    title: 'Vẻ đẹp kiến trúc cổ và nhịp sống hiện đại (HSK 4)',
    hskLevel: 4,
    paragraphs: [
      '随着 城市 化 进程 加快，许多 高楼大厦 拔地而起，同时 人们 也 越来越 重视 保护 传统 老街 和 古建筑。',
      '在 保留 历史 文化 记忆 的 基础 上 融入 现代 设计，既 让 游客 感受 到 浓郁 的 传统 魅力，又 提升 了 居民 的 生活 质量。'
    ],
    questionsJson: [
      { q: '1. Bên cạnh nhà cao tầng, đô thị ngày nay chú trọng bảo vệ điều gì?', options: ['Phố cổ và kiến trúc cổ truyền thống', 'Bãi đỗ xe cũ', 'Biển quảng cáo lớn'], answer: 0 },
      { q: '2. Kết hợp bảo tồn lịch sử và thiết kế hiện đại đem lại kết quả gì?', options: ['Giảm số lượng du khách', 'Vừa giữ nét đẹp truyền thống vừa nâng cao chất lượng sống cư dân', 'Gây ùn tắc giao thông'], answer: 1 }
    ]
  },

  // --- HSK 5 ---
  {
    title: 'Tác động của Trí tuệ nhân tạo tới học ngoại ngữ (HSK 5)',
    hskLevel: 5,
    paragraphs: [
      '人工智能 技术 的 迅猛 发展 正在 重塑 语言 学习 的 生态。 过去，许多 学习者 因 缺乏 母语 交流 环境 而 陷入 “哑巴 外语” 的 困境。',
      '如今，借助 高精度 的 语音 识别 与 智能 对话 伙伴，学习者 随时随地 都 能 进行 真实 语境 演练，系统 甚至 能 即时 纠正 语法 偏差 并 生成 个性化 学习 路径，真正 实现 因材施教。'
    ],
    questionsJson: [
      { q: '1. Khó khăn lớn của người học ngoại ngữ trước đây là gì?', options: ['Không có sách giáo khoa', 'Thiếu môi trường giao tiếp bản ngữ dẫn tới ngoại ngữ "câm"', 'Quá ít từ điển giấy'], answer: 1 },
      { q: '2. Cụm từ "因材施教" trong đoạn văn chỉ ưu điểm gì của hệ thống AI?', options: ['Dạy học phù hợp theo năng lực từng cá nhân', 'Dạy giống hệt nhau cho mọi người', 'Chỉ tập trung luyện thi'], answer: 0 }
    ]
  },
  {
    title: 'Kiên trì tích lũy và bước nhảy vọt về chất (HSK 5)',
    hskLevel: 5,
    paragraphs: [
      '任何 技能 的 掌握 都 遵循 “量变 引起 质变” 的 规律。 许多 人 在 学习 初期 热情 高涨，但 一旦 短时间 内 看不到 显著 进步 就 容易 丧失 信心。',
      '事实上，语言 能力 的 积累 往往 呈 阶梯式 上升：看似 平静 的 重复 练习，其实 正在 为 下 一 次 突破 默默 蓄力。'
    ],
    questionsJson: [
      { q: '1. Vì sao nhiều người dễ mất tự tin ở giai đoạn giữa khi học kỹ năng mới?', options: ['Do học quá nhanh', 'Vì không thấy tiến bộ rõ rệt trong thời gian ngắn', 'Do tài liệu quá dễ'], answer: 1 },
      { q: '2. Sự tích lũy năng lực ngôn ngữ được ví như hình ảnh nào?', options: ['Đường thẳng đứng', 'Đi lên theo từng bậc thang (阶梯式上升)', 'Vòng tròn khép kín'], answer: 1 }
    ]
  },
  {
    title: 'Đổi mới sáng tạo và tôn trọng bản sắc văn hóa (HSK 5)',
    hskLevel: 5,
    paragraphs: [
      '在 全球化 背景 下，跨文化 交流 变得 前所未有 的 频繁。 一些 人 担心 外来 文化 会 削弱 本土 传统，而 另 一些 学者 则 持 乐观 态度。',
      '他们 认为，真正 具有 生命力 的 文化 总是 在 开放 吸收 与 创新 表达 中 不断 丰富 自身，既 保留 核心 精神，又 赋予 传统 以 符合 时代 审美 的 新 形式。'
    ],
    questionsJson: [
      { q: '1. Quan điểm lạc quan về giao lưu văn hóa toàn cầu hóa là gì?', options: ['Nền văn hóa có sức sống sẽ làm giàu chính mình qua tiếp thu mở và sáng tạo', 'Văn hóa truyền thống chắc chắn biến mất', 'Cần đóng cửa hoàn toàn'], answer: 0 },
      { q: '2. Điều cần giữ song song với hình thức mới hợp thời đại là gì?', options: ['Tinh thần cốt lõi truyền thống', 'Ngôn ngữ cổ đại duy nhất', 'Giá bán cao'], answer: 0 }
    ]
  },
  {
    title: 'Trách nhiệm công dân trong kỷ nguyên xanh (HSK 5)',
    hskLevel: 5,
    paragraphs: [
      '应对 气候 变化 不 仅仅 是 政府 和 科研 机构 的 课题，它 同样 与 每 位 普通 公民 的 日常 选择 息息相关。',
      '从 节约 用水 用电、践行 垃圾 分类，到 优先 选择 绿色 出行 方式，看似 微小 的 环保 行动 只要 汇聚 起来，便 能 为 地球 的 可持续 发展 注入 持久 动力。'
    ],
    questionsJson: [
      { q: '1. Ứng phó biến đổi khí hậu liên quan tới ai?', options: ['Chỉ chính phủ', 'Chỉ các nhà khoa học', 'Gắn chặt với lựa chọn hàng ngày của mỗi công dân'], answer: 2 },
      { q: '2. Những hành động nhỏ như phân loại rác, đi lại xanh có ý nghĩa gì?', options: ['Tạo động lực bền bỉ cho phát triển bền vững khi cộng hưởng lại', 'Không có tác dụng gì', 'Chỉ áp dụng cho doanh nghiệp'], answer: 0 }
    ]
  }
];

// ============================================================================
// 20 ĐỀ LUYỆN VIẾT AI CHUẨN (4 ĐỀ / CẤP HSK 1 -> HSK 5)
// ============================================================================
const WRITING_PROMPTS: WritingPromptInput[] = [
  // --- HSK 1 ---
  {
    title: 'Giới thiệu bản thân và sở thích (HSK 1)',
    hskLevel: 1,
    instruction: 'Viết 3–4 câu ngắn bằng tiếng Trung giới thiệu tên, tuổi, nghề nghiệp và môn học/đồ uống yêu thích của bạn.',
    sampleHint: '你好！我叫小明，今年二十岁。我是大学生，我很喜欢学习汉语，也喜欢喝茶。'
  },
  {
    title: 'Kể về gia đình của bạn (HSK 1)',
    hskLevel: 1,
    instruction: 'Viết 3 câu đơn giản nói về số thành viên trong gia đình và công việc của bố mẹ.',
    sampleHint: '我家有四口人：爸爸、妈妈、姐姐和我。爸爸是医生，妈妈是老师。'
  },
  {
    title: 'Lịch sinh hoạt một ngày (HSK 1)',
    hskLevel: 1,
    instruction: 'Dùng mốc thời gian cơ bản viết 3–4 câu kể giờ bạn thức dậy, đi học và ăn trưa.',
    sampleHint: '我每天早上七点起床，八点去学校学习。中午十二点我在学校吃午饭。'
  },
  {
    title: 'Mua sắm cuối tuần (HSK 1)',
    hskLevel: 1,
    instruction: 'Viết 3 câu ngắn kể một lần đi cửa hàng mua hoa quả hoặc đồ dùng cùng bạn bè.',
    sampleHint: '今天星期六，我和朋友去商店买水果。我买了三个苹果，一共十块钱。'
  },

  // --- HSK 2 ---
  {
    title: 'Hoạt động học tập cuối tuần',
    hskLevel: 2,
    instruction: 'Viết 3–5 câu bằng tiếng Trung kể về hoạt động cuối tuần của bạn (gợi ý dùng 把 hoặc 因为...所以...).',
    sampleHint: '这个周末我去图书馆学习汉语。我把今天的作业做完了，然后练习听力和阅读。'
  },
  {
    title: 'Kế hoạch du lịch cùng bạn bè (HSK 2)',
    hskLevel: 2,
    instruction: 'Viết 4–5 câu nói về nơi bạn muốn đi du lịch sắp tới, phương tiện di chuyển và món ăn muốn thử.',
    sampleHint: '下个月我打算和朋友坐火车去北京旅游。我们准备去长城看看，还要尝尝北京烤鸭。'
  },
  {
    title: 'Thói quen giữ gìn sức khỏe (HSK 2)',
    hskLevel: 2,
    instruction: 'Dùng cấu trúc so sánh 比 hoặc 已经 viết 4–5 câu kể về việc tập thể dục hàng ngày của bạn.',
    sampleHint: '现在我每天早上跑步二十分钟，晚上十点半就休息。我觉得身体比以前健康多了。'
  },
  {
    title: 'Một người bạn thân thiết (HSK 2)',
    hskLevel: 2,
    instruction: 'Viết 4–5 câu miêu tả tính cách, sở thích chung và cách bạn và người bạn thân giúp đỡ nhau học tập.',
    sampleHint: '小李是我的好朋友，他很热情。我们经常一起去图书馆复习，互相帮助学习汉语。'
  },

  // --- HSK 3 ---
  {
    title: 'Chia sẻ lợi ích của việc học với AI',
    hskLevel: 3,
    instruction: 'Viết đoạn văn 4–6 câu nói về trải nghiệm dùng AI học tiếng Trung (gợi ý dùng 不仅...而且...).',
    sampleHint: '用AI学习汉语不仅方便而且很高效，它能帮我解决很多语法问题。'
  },
  {
    title: 'Kinh nghiệm ôn thi HSK hiệu quả (HSK 3)',
    hskLevel: 3,
    instruction: 'Viết đoạn văn khoảng 50–70 chữ chia sẻ cách bạn phân bổ thời gian luyện Nghe, Đọc và ghi nhớ chữ Hán.',
    sampleHint: '为了顺利通过HSK三级考试，我每天坚持花三十分钟复习生词，而且按部首记忆汉字。这样不仅记得牢，而且阅读速度也提高了。'
  },
  {
    title: 'Một chuyến đi đáng nhớ (HSK 3)',
    hskLevel: 3,
    instruction: 'Kể lại một chuyến đi chơi cùng lớp hoặc gia đình (khoảng 5–6 câu, dùng 虽然...但是... và 越...越...).',
    sampleHint: '上个月我们去山里玩儿。虽然爬山的时候很累，但是山上的风景非常漂亮，空气越往上越新鲜，大家都特别开心。'
  },
  {
    title: 'Thói quen sống xanh mỗi ngày (HSK 3)',
    hskLevel: 3,
    instruction: 'Viết 5–6 câu nêu các việc làm cụ thể bảo vệ môi trường mà bạn và mọi người xung quanh có thể thực hiện.',
    sampleHint: '为了保护环境，我平时去超市都会自带布袋，尽量少用塑料袋。另外，出门近的话我会选择骑自行车或坐地铁。'
  },

  // --- HSK 4 ---
  {
    title: 'Thói quen đọc sách trong thời đại số (HSK 4)',
    hskLevel: 4,
    instruction: 'Viết đoạn văn 60–90 chữ bày tỏ quan điểm về tầm quan trọng của việc đọc sách giấy/sách dài dù điện thoại rất phổ biến (gợi ý dùng 尽管...但是...).',
    sampleHint: '尽管手机上的短消息让获取资讯变得非常方便，但我认为每天认真阅读整本书依然十分重要。静心阅读不仅能积累深刻知识，还能培养专注与独立思考的能力。'
  },
  {
    title: 'Cách sắp xếp thời gian & Vượt qua áp lực (HSK 4)',
    hskLevel: 4,
    instruction: 'Viết đoạn văn 60–90 chữ chia sẻ kinh nghiệm của bản thân giúp giữ bình tĩnh và nâng cao hiệu suất khi nhiều việc dồn lại.',
    sampleHint: '每当学习任务较多时，我不会盲目焦虑，而是把需要完成的任务按轻重缓急列出来。只要合理安排顺序并一步步落实，压力就会减轻，效率也会明显提高。'
  },
  {
    title: 'Giá trị của giao tiếp và lắng nghe (HSK 4)',
    hskLevel: 4,
    instruction: 'Viết một đoạn ngắn (60–90 chữ) phân tích vì sao biết lắng nghe lại giúp hạn chế hiểu lầm trong gia đình và công việc.',
    sampleHint: '人与人之间产生误会，往往是因为只急着表达自己而忽略了对方的感受。如果双方都能耐心倾听并站在对方角度思考问题，很多矛盾就能顺利化解。'
  },
  {
    title: 'Chuẩn bị hành trang nghề nghiệp tương lai (HSK 4)',
    hskLevel: 4,
    instruction: 'Viết đoạn văn 70–90 chữ trình bày những kỹ năng bạn đang trau dồi (ngoại ngữ, chuyên môn, làm việc nhóm) cho công việc mơ ước.',
    sampleHint: '为了适应未来的职场需求，除了扎实的专业知识以外，我正在努力提高汉语沟通能力。同时，我也积极参加团队项目，积累实际解决问题的经验。'
  },

  // --- HSK 5 ---
  {
    title: 'Trí tuệ nhân tạo & Cá nhân hóa việc học ngoại ngữ (HSK 5)',
    hskLevel: 5,
    instruction: 'Viết bài văn ngắn (90–120 chữ Hán) phân tích cơ hội mà AI mang lại cho người tự học tiếng Trung và vai trò chủ động của người học.',
    sampleHint: '人工智能技术的迅猛发展彻底改善了缺乏母语交流环境的难题。借助智能辅导与即时纠错功能，学习者能够根据自身薄弱环节制定个性化路线。然而，技术终究只是辅助工具，唯有保持自律与持久坚持，才能真正实现语言能力的突破。'
  },
  {
    title: 'Đối diện thất bại để trưởng thành (HSK 5)',
    hskLevel: 5,
    instruction: 'Viết đoạn nghị luận (90–120 chữ) bàn về thái độ tích cực khi gặp thất bại trong học tập hoặc khởi nghiệp.',
    sampleHint: '人生道路上极少有人能够一帆风顺。面对挫折时，消极逃避只会让人停滞不前；相反，把每一次失误视为宝贵的反馈，冷静分析根源并及时调整方向，才能在不断磨砺中走向成熟与成功。'
  },
  {
    title: 'Lối sống tối giản của giới trẻ hiện đại (HSK 5)',
    hskLevel: 5,
    instruction: 'Viết đoạn văn 90–120 chữ nêu nhận định về xu hướng "Sống tối giản" (极简生活) và tác động tích cực đến tinh thần.',
    sampleHint: '近年来，极简生活逐渐受到都市青年的青睐。它并非鼓励清苦度日，而是引导人们剔除冗余的物质欲望，将有限的时间与精力聚焦于健康管理、亲情陪伴以及自我提升等更具长期价值的领域，从而收获更从容的内心秩序。'
  },
  {
    title: 'Bảo tồn bản sắc truyền thống trong kỷ nguyên toàn cầu hóa (HSK 5)',
    hskLevel: 5,
    instruction: 'Viết bài ngắn 90–120 chữ bàn về cách kết hợp giữ gìn văn hóa truyền thống với đổi mới sáng tạo đương đại.',
    sampleHint: '在全球化浪潮下，传统文化的传承既面临挑战也迎来新的机遇。真正富有生命力的文化不应固步自封，而要在坚守核心精神的同时，巧妙融入现代审美与数字媒介，使年轻一代在日常体验中自发认同并传播这份文化财富。'
  }
];

function segmentChineseToTokens(
  sentence: string,
  vocabMap: Map<string, VocabEntry>,
  extraGlossMap: Record<string, { mean: string; pos: string }>
): ReadingToken[] {
  const s = sentence.trim();
  const rawUnits: string[] = [];
  let i = 0;

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Punctuation or ASCII token: attach to previous unit if exists
    if (!/[\u4e00-\u9fff]/.test(ch)) {
      if (/[A-Za-z0-9]/.test(ch)) {
        let j = i;
        while (j < s.length && /[A-Za-z0-9\-]/.test(s[j])) j++;
        rawUnits.push(s.slice(i, j));
        i = j;
        continue;
      }
      if (rawUnits.length > 0) {
        rawUnits[rawUnits.length - 1] += ch;
      } else {
        rawUnits.push(ch);
      }
      i++;
      continue;
    }

    // Greedy longest-match from 4 down to 1 Hanzi
    let matched = '';
    for (let len = 4; len >= 2; len--) {
      const sub = s.slice(i, i + len);
      if (sub.length === len && (extraGlossMap[sub] || vocabMap.has(sub))) {
        matched = sub;
        break;
      }
    }
    if (!matched) {
      matched = ch;
    }
    rawUnits.push(matched);
    i += matched.length;
  }

  let lookupCount = 0;
  const tokens = rawUnits.map((unit) => {
    const bare = unit.replace(/[，。？！；：“”‘’（）()、,.?!;:\s]/g, '').trim();
    const extra = extraGlossMap[bare];
    const vHit = bare.length >= 2 ? vocabMap.get(bare) : undefined;
    const lookup = extra ? extra : vHit ? { mean: vHit.meaning, pos: vHit.pos } : null;
    if (lookup) lookupCount++;
    return {
      hanzi: unit,
      pinyin: bare ? makePinyin(bare) : '',
      lookup
    };
  });

  // Fallback: if no multi-char word matched, enable lookup on 1-char vocab words
  if (lookupCount < 2) {
    for (const tok of tokens) {
      if (tok.lookup) continue;
      const bare = tok.hanzi.replace(/[，。？！；：“”‘’（）()、,.?!;:\s]/g, '').trim();
      const vHit = bare ? vocabMap.get(bare) : undefined;
      if (vHit && vHit.meaning) {
        tok.lookup = { mean: vHit.meaning, pos: vHit.pos };
      }
    }
  }

  return tokens;
}

function stripOptPrefix(opt: string): string {
  return opt.replace(/^[A-F][.、:\s]+/i, '').trim();
}

function cleanQuizQuestion(qText: string, idxNum: number): string {
  const cleaned = qText.replace(/^\d+[.、:\s]+/, '').trim();
  return `${idxNum}. ${cleaned}`;
}

function buildExtraSkillsForLevel(
  lv: number,
  vocabList: VocabEntry[],
  vocabMap: Map<string, VocabEntry>,
  grammarList: GrammarEntry[],
  examsList: ExamEntry[],
  no7zList: No7zSkillSentence[]
): {
  extraListening: ListeningItemInput[];
  extraReading: ReadingItemInput[];
  extraWriting: WritingPromptInput[];
} {
  const lvVocabs = vocabList.filter((v) => v.hskLevel === lv);
  const lvGrammars = grammarList.filter((g) => g.hskLevel === lv);
  const lvExams = examsList.filter((e) => e.level === lv);

  // Build clean Chinese sentence pool for Lesson-based skills
  const lessonSentences: Array<{ hanzi: string; pinyin: string; vi: string; keyword?: string }> = [];
  const seenSent = new Set<string>();

  for (const v of lvVocabs) {
    const hz = (v.exampleHanzi || '').trim();
    if (hz.length >= 6 && !seenSent.has(hz)) {
      seenSent.add(hz);
      lessonSentences.push({
        hanzi: hz,
        pinyin: v.examplePinyin || makePinyin(hz),
        vi: v.exampleVi || `${v.hanzi}: ${v.meaning}`,
        keyword: v.hanzi
      });
    }
  }
  for (const g of lvGrammars) {
    for (const ex of g.examplesJson || []) {
      const hz = (ex.hanzi || '').trim();
      if (hz.length >= 6 && /[\u4e00-\u9fff]{4,}/.test(hz) && !seenSent.has(hz)) {
        seenSent.add(hz);
        lessonSentences.push({
          hanzi: hz,
          pinyin: ex.pinyin || makePinyin(hz),
          vi: ex.vi || `Ví dụ ngữ pháp ${g.title}`
        });
      }
    }
  }

  // Group no7z HSK 3.0 sentences by topic for thematic exercises
  const no7zByTopic = new Map<string, { topicVi: string; items: No7zSkillSentence[] }>();
  for (const s of no7zList) {
    if (!s.chinese || s.chinese.length < 5) continue;
    const entry = no7zByTopic.get(s.topic) || { topicVi: s.topicVi, items: [] };
    entry.items.push(s);
    no7zByTopic.set(s.topic, entry);
  }
  const topicGroups = [...no7zByTopic.values()].filter((g) => g.items.length >= 3);

  const pickTargetWord = (s: No7zSkillSentence): VocabEntry | null => {
    const hits = (s.tokens || [])
      .map((t) => vocabMap.get(t))
      .filter((v): v is VocabEntry => Boolean(v && v.meaning && s.chinese.includes(v.hanzi)));
    return hits.find((v) => v.hskLevel === lv && v.hanzi.length >= 2) || hits.find((v) => v.hanzi.length >= 2) || hits[0] || null;
  };

  // =========================================================================
  // 1. EXTRA LISTENING (+46 per level -> 50 total: 24 Exam + 12 HSK 3.0 Topic + 10 Lesson)
  // =========================================================================
  const extraListening: ListeningItemInput[] = [];
  const examListeningPool = lvExams.flatMap((ex) =>
    (ex.questions || [])
      .filter(
        (q) =>
          q.part.includes('Nghe') &&
          q.options.length >= 2 &&
          q.correctIndex >= 0 &&
          q.correctIndex < q.options.length &&
          ((q.audioText && q.audioText.trim().length >= 6) || Boolean(q.audioUrl))
      )
      .map((q) => ({ ...q, examTitle: ex.title }))
  );

  // Pick up to 4 single-clip native audioUrl items + 20 grouped 3-clip sets = 24 Exam Listening
  const nativeAudioItems = examListeningPool.filter(
    (q) => q.audioUrl && q.audioText && q.audioText.trim().length >= 6
  );
  const usedListenPrompts = new Set<string>();
  let examListenCount = 0;

  for (const nq of nativeAudioItems) {
    if (examListenCount >= 4) break;
    const key = `${nq.audioText}::${nq.prompt}`;
    if (usedListenPrompts.has(key)) continue;
    usedListenPrompts.add(key);
    examListenCount++;
    extraListening.push({
      title: `[Đề thi HSK ${lv}] Audio gốc — Câu nghe thực tế ${String(examListenCount).padStart(2, '0')}`,
      hskLevel: lv,
      audioText: nq.audioText!.trim(),
      audioUrl: nq.audioUrl!,
      pinyin: makePinyin(nq.audioText!.trim()),
      translation: `${nq.explain}`,
      questionsJson: [
        {
          q: cleanQuizQuestion(nq.prompt, 1),
          options: nq.options.map((o) => stripOptPrefix(o)),
          answer: nq.correctIndex
        }
      ]
    });
  }

  const textListenPool = examListeningPool.filter(
    (q) => q.audioText && q.audioText.trim().length >= 6 && !usedListenPrompts.has(`${q.audioText}::${q.prompt}`)
  );

  let cursorL = 0;
  while (examListenCount < 24 && cursorL < textListenPool.length) {
    const group: typeof textListenPool = [];
    while (group.length < 3 && cursorL < textListenPool.length) {
      const cand = textListenPool[cursorL++];
      const k = `${cand.audioText}::${cand.prompt}`;
      if (!usedListenPrompts.has(k)) {
        usedListenPrompts.add(k);
        group.push(cand);
      }
    }
    if (group.length === 0) break;
    examListenCount++;

    const combinedText = group
      .map((g, i) => `（${i + 1}）${g.audioText!.trim()}`)
      .join('\n');
    const combinedTrans = group
      .map((g, i) => `(${i + 1}) ${g.explain}`)
      .join('\n');

    extraListening.push({
      title: `[Đề thi HSK ${lv}] Tổng hợp Nghe hiểu ${String(examListenCount).padStart(2, '0')}`,
      hskLevel: lv,
      audioText: combinedText,
      audioUrl: null,
      pinyin: makePinyin(combinedText),
      translation: combinedTrans,
      questionsJson: group.map((g, idx) => ({
        q: cleanQuizQuestion(g.prompt, idx + 1),
        options: g.options.map((o) => stripOptPrefix(o)),
        answer: g.correctIndex
      }))
    });
  }

  // 12 Thematic HSK 3.0 Listening sets from no7z corpus
  let topicListenCount = 0;
  for (let t = 0; t < topicGroups.length && topicListenCount < 12; t++) {
    const tg = topicGroups[t];
    const slice = tg.items.slice(0, 3);
    const quizItems: SkillQuiz[] = [];
    const glossLines: string[] = [];

    slice.forEach((s, qIdx) => {
      const target = pickTargetWord(s) || lvVocabs[(t * 7 + qIdx * 11) % Math.max(1, lvVocabs.length)];
      const d1 = lvVocabs[(t * 13 + qIdx * 5 + 3) % lvVocabs.length];
      const d2 = lvVocabs[(t * 13 + qIdx * 5 + 17) % lvVocabs.length];
      const d3 = lvVocabs[(t * 13 + qIdx * 5 + 31) % lvVocabs.length];
      const ans = (t + qIdx) % 4;
      const distList = [d1, d2, d3]
        .filter((x) => x && x.hanzi !== target.hanzi)
        .map((x) => `${x.hanzi} (${x.pinyin}) — ${x.meaning}`);
      while (distList.length < 3) distList.push(`Phương án khác #${distList.length + 1}`);
      const opts = distList.slice(0, 3);
      opts.splice(ans, 0, `${target.hanzi} (${target.pinyin}) — ${target.meaning}`);
      glossLines.push(`(${qIdx + 1}) Từ trọng tâm "${target.hanzi}" (${target.pinyin}): ${target.meaning}`);
      quizItems.push({
        q: `${qIdx + 1}. Nghe câu (${qIdx + 1}) và chọn từ khóa HSK 3.0 xuất hiện đúng trong câu:`,
        options: opts,
        answer: ans
      });
    });

    topicListenCount++;
    const combinedText = slice.map((s, i) => `（${i + 1}）${s.chinese}`).join('\n');
    extraListening.push({
      title: `[HSK 3.0 · ${tg.topicVi}] Luyện nghe chủ đề ${String(topicListenCount).padStart(2, '0')} (HSK ${lv})`,
      hskLevel: lv,
      audioText: combinedText,
      audioUrl: null,
      pinyin: slice.map((s, i) => `(${i + 1}) ${s.pinyin || makePinyin(s.chinese)}`).join('\n'),
      translation: glossLines.join('\n'),
      questionsJson: quizItems
    });
  }

  // Lesson-sourced Listening sets up to 46 extra total (so 4 + 46 = 50 per level)
  let lessonL = 0;
  while (extraListening.length < 46 && lessonSentences.length >= 3) {
    const s = lessonL++;
    const slice = [
      lessonSentences[(s * 3) % lessonSentences.length],
      lessonSentences[(s * 3 + 1) % lessonSentences.length],
      lessonSentences[(s * 3 + 2) % lessonSentences.length]
    ].filter(Boolean);
    if (slice.length === 0) break;

    const combinedText = slice.map((item, i) => `（${i + 1}）${item.hanzi}`).join('\n');
    const combinedTrans = slice.map((item, i) => `(${i + 1}) ${item.vi}`).join('\n');
    const questionsJson: SkillQuiz[] = slice.map((item, qIdx) => {
      const d1 = lessonSentences[(s * 3 + qIdx + 5) % lessonSentences.length]?.vi || 'Đi thư viện vào cuối tuần';
      const d2 = lessonSentences[(s * 3 + qIdx + 11) % lessonSentences.length]?.vi || 'Uống trà cùng bạn bè';
      const d3 = lessonSentences[(s * 3 + qIdx + 17) % lessonSentences.length]?.vi || 'Làm bài tập tiếng Trung';
      const ans = (s + qIdx) % 4;
      const opts = [d1, d2, d3].map((x) => (x === item.vi ? `${x} (khác ngữ cảnh)` : x));
      opts.splice(ans, 0, item.vi);
      return {
        q: `${qIdx + 1}. Câu (${qIdx + 1}) trong đoạn nghe mang ý nghĩa nào?`,
        options: opts,
        answer: ans
      };
    });

    extraListening.push({
      title: `[Bài học HSK ${lv}] Luyện nghe câu mẫu ${String(s + 1).padStart(2, '0')}`,
      hskLevel: lv,
      audioText: combinedText,
      audioUrl: null,
      pinyin: makePinyin(combinedText),
      translation: combinedTrans,
      questionsJson
    });
  }

  // =========================================================================
  // 2. EXTRA READING (+46 per level -> 50 total: 24 Exam + 12 HSK 3.0 Topic + 10 Lesson)
  // =========================================================================
  const extraReading: ReadingItemInput[] = [];
  const examReadingPool = lvExams.flatMap((ex) =>
    (ex.questions || [])
      .filter(
        (q) =>
          !q.part.includes('Nghe') &&
          q.questionType !== 'writing' &&
          q.questionType !== 'speaking' &&
          q.options.length >= 2 &&
          q.correctIndex >= 0 &&
          q.correctIndex < q.options.length &&
          !/^Nghĩa tiếng Việt/.test(q.prompt.trim()) &&
          /[\u4e00-\u9fff]{5,}/.test(q.prompt)
      )
      .map((q) => ({ ...q, examTitle: ex.title }))
  );

  let cursorR = 0;
  let examReadCount = 0;
  const usedReadPrompt = new Set<string>();

  while (examReadCount < 24 && cursorR < examReadingPool.length) {
    const group: typeof examReadingPool = [];
    while (group.length < 3 && cursorR < examReadingPool.length) {
      const cand = examReadingPool[cursorR++];
      const key = cand.prompt.slice(0, 48);
      if (!usedReadPrompt.has(key)) {
        usedReadPrompt.add(key);
        group.push(cand);
      }
    }
    if (group.length === 0) break;
    examReadCount++;

    const paragraphs: string[] = [];
    const questionsJson: SkillQuiz[] = [];

    group.forEach((g, idx) => {
      const rawLines = g.prompt
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const chinesePassage =
        rawLines.find((l) => /[\u4e00-\u9fff]{5,}/.test(l) && !/^(读句子|选词填空|请选择|请将下列|Ngữ pháp)/.test(l)) ||
        rawLines[rawLines.length - 1] ||
        g.prompt;

      const correctOptClean = stripOptPrefix(g.options[g.correctIndex] || '').replace(/\s*\([^)]*\)\s*$/, '');
      const fullPassage = chinesePassage.includes('____')
        ? chinesePassage.replace(/（\s*____\s*）|____/g, correctOptClean)
        : chinesePassage;

      paragraphs.push(fullPassage);
      questionsJson.push({
        q: cleanQuizQuestion(rawLines.join(' — '), idx + 1),
        options: g.options.map((o) => stripOptPrefix(o)),
        answer: g.correctIndex
      });
    });

    extraReading.push({
      title: `[Đề thi HSK ${lv}] Đọc hiểu trích đề thi ${String(examReadCount).padStart(2, '0')}`,
      hskLevel: lv,
      paragraphsJson: paragraphs.map((p) => ({
        tokens: segmentChineseToTokens(p, vocabMap, EXTRA_GLOSS)
      })),
      questionsJson
    });
  }

  // 12 Thematic HSK 3.0 Reading sets from no7z corpus (segmented tap-to-lookup!)
  let topicReadCount = 0;
  for (let t = 0; t < topicGroups.length && topicReadCount < 12; t++) {
    const tg = topicGroups[(t + 3) % topicGroups.length];
    const startIdx = tg.items.length >= 6 ? 3 : 0;
    const slice = tg.items.slice(startIdx, startIdx + 3);
    if (slice.length === 0) continue;

    const paragraphsJson = slice.map((s) => ({
      tokens: segmentChineseToTokens(s.chinese, vocabMap, EXTRA_GLOSS)
    }));

    const questionsJson: SkillQuiz[] = slice.map((s, qIdx) => {
      const target = pickTargetWord(s) || lvVocabs[(t * 9 + qIdx * 13) % Math.max(1, lvVocabs.length)];
      const blank = s.chinese.includes(target.hanzi)
        ? s.chinese.replace(target.hanzi, '（ ____ ）')
        : s.chinese;
      const d1 = lvVocabs[(t * 11 + qIdx * 7 + 5) % lvVocabs.length];
      const d2 = lvVocabs[(t * 11 + qIdx * 7 + 19) % lvVocabs.length];
      const d3 = lvVocabs[(t * 11 + qIdx * 7 + 37) % lvVocabs.length];
      const ans = (t + qIdx + 1) % 4;
      const dists = [d1, d2, d3]
        .filter((x) => x && x.hanzi !== target.hanzi)
        .map((x) => `${x.hanzi} (${x.pinyin})`);
      while (dists.length < 3) dists.push(`Từ khác #${dists.length + 1}`);
      const opts = dists.slice(0, 3);
      opts.splice(ans, 0, `${target.hanzi} (${target.pinyin})`);
      return {
        q: `${qIdx + 1}. Chọn từ chuẩn HSK 3.0 điền vào câu (${qIdx + 1}): ${blank}`,
        options: opts,
        answer: ans
      };
    });

    topicReadCount++;
    extraReading.push({
      title: `[HSK 3.0 · ${tg.topicVi}] Đọc hiểu chủ đề ${String(topicReadCount).padStart(2, '0')} (HSK ${lv})`,
      hskLevel: lv,
      paragraphsJson,
      questionsJson
    });
  }

  // Lesson-sourced Reading sets up to 46 extra total (so 4 + 46 = 50 per level)
  let lessonR = 0;
  while (extraReading.length < 46 && lessonSentences.length >= 3) {
    const s = lessonR++;
    const slice = [
      lessonSentences[(s * 4 + 18) % lessonSentences.length],
      lessonSentences[(s * 4 + 19) % lessonSentences.length],
      lessonSentences[(s * 4 + 20) % lessonSentences.length]
    ].filter(Boolean);
    if (slice.length === 0) break;

    const paragraphsJson = slice.map((item) => ({
      tokens: segmentChineseToTokens(item.hanzi, vocabMap, EXTRA_GLOSS)
    }));

    const questionsJson: SkillQuiz[] = slice.map((item, qIdx) => {
      const d1 = lessonSentences[(s * 4 + qIdx + 7) % lessonSentences.length]?.vi || 'Câu mô tả hoạt động học tập';
      const d2 = lessonSentences[(s * 4 + qIdx + 13) % lessonSentences.length]?.vi || 'Câu hỏi đường tới thư viện';
      const d3 = lessonSentences[(s * 4 + qIdx + 23) % lessonSentences.length]?.vi || 'Câu nói về thời tiết hôm nay';
      const ans = (s + qIdx + 1) % 4;
      const opts = [d1, d2, d3].map((x) => (x === item.vi ? `${x} (ngữ cảnh khác)` : x));
      opts.splice(ans, 0, item.vi);
      return {
        q: `${qIdx + 1}. Đoạn (${qIdx + 1}) "${item.hanzi}" có nghĩa chính xác là:`,
        options: opts,
        answer: ans
      };
    });

    extraReading.push({
      title: `[Bài học HSK ${lv}] Đọc hiểu ngữ cảnh ${String(s + 1).padStart(2, '0')}`,
      hskLevel: lv,
      paragraphsJson,
      questionsJson
    });
  }

  // =========================================================================
  // 3. EXTRA WRITING (+46 per level -> 50 total: 20 Exam + 26 Grammar)
  // =========================================================================
  const extraWriting: WritingPromptInput[] = [];
  const examWritingPool = lvExams.flatMap((ex) =>
    (ex.questions || []).filter(
      (q) => q.questionType === 'writing' && (q.answerText || (q.options && q.options[0]))
    )
  );

  const usedWriteHint = new Set<string>();
  const usedWriteTitle = new Set<string>();
  let examWriteCount = 0;

  for (const wq of examWritingPool) {
    if (examWriteCount >= 20) break;
    const hint = (wq.answerText || wq.options[0] || '').trim();
    if (!hint || usedWriteHint.has(hint)) continue;
    usedWriteHint.add(hint);
    examWriteCount++;
    const title = `[Đề thi HSK ${lv}] Thực hành viết ${String(examWriteCount).padStart(2, '0')}`;
    usedWriteTitle.add(title);
    extraWriting.push({
      title,
      hskLevel: lv,
      instruction: `${wq.prompt} (Trích từ ${wq.part} — gõ phím hoặc vẽ tay rồi bấm để AI chấm sửa).`,
      sampleHint: hint
    });
  }

  // Fallback for HSK 1 or if < 20 unique exam writing items
  let fbStep = 0;
  while (examWriteCount < 20 && lessonSentences.length > 0 && fbStep < lessonSentences.length * 2) {
    const item = lessonSentences[(fbStep * 5 + 3) % lessonSentences.length];
    fbStep++;
    if (!item || usedWriteHint.has(item.hanzi)) continue;
    usedWriteHint.add(item.hanzi);
    examWriteCount++;
    const title = `[Đề thi HSK ${lv}] Luyện viết câu chuẩn ${String(examWriteCount).padStart(2, '0')}`;
    usedWriteTitle.add(title);
    extraWriting.push({
      title,
      hskLevel: lv,
      instruction: `Dựa theo nghĩa tiếng Việt "${item.vi}", hãy viết lại câu tiếng Trung hoàn chỉnh (có thể dùng từ gợi ý "${item.keyword || ''}").`,
      sampleHint: item.hanzi
    });
  }

  // 26 Grammar-sourced Writing prompts per level (distinct HSK 3.0 grammar lessons)
  let gramWriteCount = 0;
  for (let i = 0; i < lvGrammars.length && gramWriteCount < 26; i++) {
    const g = lvGrammars[(i * 3) % lvGrammars.length];
    const ex = g.examplesJson?.[0];
    if (!ex?.hanzi) continue;
    const cleanG = g.title.replace(/^HSK \d+ · /, '');
    const title = `[Ngữ pháp HSK ${lv}] ${cleanG}`;
    if (usedWriteTitle.has(title)) continue;
    usedWriteTitle.add(title);
    gramWriteCount++;
    extraWriting.push({
      title,
      hskLevel: lv,
      instruction: `Vận dụng cấu trúc "${g.formula}" viết 2–3 câu tiếng Trung hoàn chỉnh (hoặc 1 đoạn ngắn). Ví dụ gợi ý: "${ex.vi}".`,
      sampleHint: ex.hanzi
    });
  }

  // Top up to 46 extra if needed
  let extraWIdx = 1;
  while (extraWriting.length < 46 && no7zList.length > 0) {
    const s = no7zList[(extraWIdx * 11) % no7zList.length];
    extraWIdx++;
    if (!s || usedWriteHint.has(s.chinese)) continue;
    usedWriteHint.add(s.chinese);
    extraWriting.push({
      title: `[HSK 3.0 · ${s.topicVi}] Luyện viết mở rộng ${String(extraWriting.length + 1).padStart(2, '0')} (HSK ${lv})`,
      hskLevel: lv,
      instruction: `Chủ đề "${s.topicVi}" (HSK 3.0 Cấp ${lv}): hãy viết 2–3 câu tiếng Trung tự nhiên liên quan câu gợi ý (${s.pinyin}).`,
      sampleHint: s.chinese
    });
  }

  return { extraListening, extraReading, extraWriting };
}

const SPEAKING_QA_BANK: Record<number, Array<{ qHanzi: string; qVi: string; ansHanzi: string; ansVi: string; tips: string }>> = {
  1: [
    { qHanzi: '你好！你叫什么名字？你是哪国人？', qVi: 'Chào bạn! Bạn tên là gì? Bạn là người nước nào?', ansHanzi: '你好！我叫明英，我是越南人。', ansVi: 'Chào bạn! Tôi tên là Minh Anh, tôi là người Việt Nam.', tips: 'Dùng cấu trúc 我叫... và 我是...人。' },
    { qHanzi: '你家有几口人？他们是谁？', qVi: 'Gia đình bạn có mấy người? Họ là những ai?', ansHanzi: '我家有四口人，爸爸、妈妈、姐姐和我。', ansVi: 'Nhà tôi có 4 người: bố, mẹ, chị gái và tôi.', tips: 'Chú ý lượng từ 口 dùng cho số thành viên gia đình.' },
    { qHanzi: '今天星期几？你几点去学校？', qVi: 'Hôm nay thứ mấy? Mấy giờ bạn đi học?', ansHanzi: '今天星期三，我早上七点半去学校。', ansVi: 'Hôm nay thứ Tư, 7 rưỡi sáng tôi đi học.', tips: 'Trật tự thời gian tiếng Trung đi từ lớn đến nhỏ.' },
    { qHanzi: '你喜欢吃什么水果？喜欢喝茶吗？', qVi: 'Bạn thích ăn hoa quả gì? Có thích uống trà không?', ansHanzi: '我喜欢吃苹果，也喜欢喝热茶。', ansVi: 'Tôi thích ăn táo, cũng thích uống trà nóng.', tips: 'Nhấn rõ thanh 3 ở 果 và thanh 2 ở 茶.' },
    { qHanzi: '明天你想去哪儿？买什么东西？', qVi: 'Ngày mai bạn muốn đi đâu? Mua đồ gì?', ansHanzi: '明天我想去商店买一本汉语书。', ansVi: 'Ngày mai tôi muốn đi cửa hàng mua một quyển sách tiếng Trung.', tips: 'Dùng lượng từ 本 cho sách vở.' },
    { qHanzi: '现在几点了？你中午在哪儿吃饭？', qVi: 'Bây giờ mấy giờ rồi? Buổi trưa bạn ăn cơm ở đâu?', ansHanzi: '现在十二点了，我中午在学校食堂吃饭。', ansVi: 'Bây giờ 12 giờ rồi, buổi trưa tôi ăn cơm ở nhà ăn trường học.', tips: 'Nhớ đặt cụm địa điểm 在... trước động từ 吃饭.' },
    { qHanzi: '你会说汉语吗？你会写汉字吗？', qVi: 'Bạn biết nói tiếng Trung không? Bạn biết viết chữ Hán không?', ansHanzi: '我会说一点儿汉语，也会写一些简单的汉字。', ansVi: 'Tôi biết nói một chút tiếng Trung và cũng biết viết vài chữ Hán đơn giản.', tips: 'Dùng động từ năng nguyện 会 để nói kỹ năng học được.' },
    { qHanzi: '今天天气怎么样？热不热？', qVi: 'Hôm nay thời tiết thế nào? Có nóng không?', ansHanzi: '今天天气很好，不冷也不热，很舒服。', ansVi: 'Hôm nay thời tiết rất đẹp, không lạnh cũng không nóng, rất dễ chịu.', tips: 'Luyện mẫu câu 不A也不B (không A cũng không B).' },
    { qHanzi: '你的好朋友是谁？他今年多大了？', qVi: 'Bạn thân của bạn là ai? Năm nay bạn ấy bao nhiêu tuổi?', ansHanzi: '我的好朋友是大卫，他今年二十一岁，我们在一个班学习。', ansVi: 'Bạn thân của tôi là David, năm nay cậu ấy 21 tuổi, chúng tôi học cùng lớp.', tips: 'Phát âm rõ 岁 (suì) và 朋友 (péngyou, thanh nhẹ).' },
    { qHanzi: '你晚上在家常做什么？', qVi: 'Buổi tối ở nhà bạn thường làm gì?', ansHanzi: '我晚上在家复习生词，然后听音乐或者看电视。', ansVi: 'Buổi tối ở nhà tôi ôn từ mới, sau đó nghe nhạc hoặc xem TV.', tips: 'Nối 2 hoạt động tự nhiên bằng 然后 (sau đó).' }
  ],
  2: [
    { qHanzi: '昨天晚上你几点睡觉？睡得好吗？', qVi: 'Tối qua mấy giờ bạn đi ngủ? Ngủ có ngon không?', ansHanzi: '昨天晚上我十一点睡觉，睡得很好。', ansVi: 'Tối qua 11 giờ tôi đi ngủ, ngủ rất ngon.', tips: 'Sử dụng bổ ngữ trạng thái 睡得很好.' },
    { qHanzi: '你学汉语多长时间了？觉得难不难？', qVi: 'Bạn học tiếng Trung bao lâu rồi? Thấy có khó không?', ansHanzi: '我学汉语三个月了，我觉得汉字有点儿难，但是很有意思。', ansVi: 'Tôi học tiếng Trung 3 tháng rồi, chữ Hán hơi khó nhưng rất thú vị.', tips: 'Phân biệt 有点儿 + tính từ và 一点儿.' },
    { qHanzi: '上个周末你和朋友去哪儿玩儿了？', qVi: 'Cuối tuần trước bạn và bạn bè đi đâu chơi?', ansHanzi: '上个周末我们去公园踢足球，玩儿得非常开心。', ansVi: 'Cuối tuần trước chúng tôi ra công viên đá bóng, chơi rất vui.', tips: 'Nhớ thêm trợ từ 了 cuối động tác đã hoàn thành.' },
    { qHanzi: '你平常坐公共汽车还是骑自行车上班？', qVi: 'Bình thường bạn đi xe buýt hay đi xe đạp đi làm?', ansHanzi: '因为我家离公司不太远，所以我每天骑自行车上班。', ansVi: 'Vì nhà tôi cách công ty không xa lắm nên ngày nào tôi cũng đạp xe đi làm.', tips: 'Kết hợp cặp liên từ 因为...所以...' },
    { qHanzi: '明天天气怎么样？你打算穿什么衣服？', qVi: 'Ngày mai thời tiết thế nào? Bạn định mặc gì?', ansHanzi: '天气预报说明天有点儿冷，我打算穿一件厚衣服。', ansVi: 'Dự báo thời tiết nói mai hơi lạnh, tôi định mặc một chiếc áo dày.', tips: 'Dùng từ 打算 + động từ để nói kế hoạch.' },
    { qHanzi: '你最喜欢什么运动？一周运动几次？', qVi: 'Bạn thích môn thể thao nào nhất? Một tuần tập mấy lần?', ansHanzi: '我最喜欢跑步和游泳，我每周运动三次，每次四十分钟。', ansVi: 'Tôi thích chạy bộ và bơi lội nhất, mỗi tuần tập 3 lần, mỗi lần 40 phút.', tips: 'Nêu rõ tần suất 每周...次 và thời lượng 每次...' },
    { qHanzi: '你把今天的作业都做完了吗？', qVi: 'Bạn đã làm xong hết bài tập hôm nay chưa?', ansHanzi: '我已经把今天的作业都做完了，还复习了十个新汉字。', ansVi: 'Tôi đã làm xong hết bài tập hôm nay rồi, còn ôn thêm 10 chữ Hán mới.', tips: 'Luyện câu chữ 把 kết hợp 已经...了.' },
    { qHanzi: '你觉得坐火车旅游怎么样？比坐飞机贵吗？', qVi: 'Bạn thấy đi du lịch bằng tàu hỏa thế nào? Có đắt hơn máy bay không?', ansHanzi: '我觉得坐火车很方便，比坐飞机便宜得多，还能看沿途的风景。', ansVi: 'Tôi thấy đi tàu hỏa rất tiện, rẻ hơn máy bay nhiều lại ngắm được cảnh dọc đường.', tips: 'Dùng câu so sánh 比... + tính từ + 得多.' },
    { qHanzi: '生病的时候应该注意些什么？', qVi: 'Khi bị ốm nên chú ý những điều gì?', ansHanzi: '生病的时候要按时吃药，多喝热水，还要早点儿休息。', ansVi: 'Khi bị ốm phải uống thuốc đúng giờ, uống nhiều nước ấm và nghỉ ngơi sớm.', tips: 'Liệt kê 3 lời khuyên ngắn gọn dùng 要...还要...' },
    { qHanzi: '请你介绍一下你平时去超市都买什么东西。', qVi: 'Hãy giới thiệu bình thường đi siêu thị bạn hay mua những gì.', ansHanzi: '我去超市一般买牛奶、鸡蛋、水果和蔬菜，有时候也买一些面包。', ansVi: 'Đi siêu thị tôi thường mua sữa, trứng, hoa quả và rau củ, thỉnh thoảng mua thêm bánh mì.', tips: 'Nhớ dừng nhẹ giữa các danh từ liệt kê bằng dấu 顿号.' }
  ],
  3: [
    { qHanzi: '请介绍一下你的家乡有什么著名的地方和特产。', qVi: 'Hãy giới thiệu quê hương bạn có địa danh và đặc sản nào nổi tiếng.', ansHanzi: '我的家乡风景很美，不仅有清澈的湖水，而且有很多美味的传统小吃，欢迎大家来旅游。', ansVi: 'Quê hương tôi phong cảnh rất đẹp, không chỉ có hồ nước trong xanh mà còn có nhiều món ăn truyền thống ngon.', tips: 'Thi Nói HSK 3.0 Cấp 3 cần nối 2–3 câu bằng 不仅...而且...' },
    { qHanzi: '你一般用什么方法记住新学的汉字？', qVi: 'Bạn thường dùng cách nào để nhớ chữ Hán mới học?', ansHanzi: '我先了解每个汉字的偏旁部首，然后每天在练习本上写十遍，再用来造句。', ansVi: 'Tôi tìm hiểu bộ thủ của từng chữ trước, sau đó viết 10 lần mỗi ngày rồi đặt câu.', tips: 'Dùng chuỗi liên từ 先...然后...再...' },
    { qHanzi: '如果你遇到学习上的难题，你会向谁请教？', qVi: 'Nếu gặp bài khó trong học tập, bạn sẽ hỏi ai?', ansHanzi: '遇到不懂的问题时，我会先自己查词典思考，如果还是不明白，就去请教老师或者和同学讨论。', ansVi: 'Khi gặp vấn đề chưa hiểu, tôi tự tra từ điển suy nghĩ trước, nếu vẫn chưa rõ sẽ hỏi thầy cô hoặc thảo luận với bạn.', tips: 'Dùng cấu trúc 如果...就...' },
    { qHanzi: '你觉得多听中文歌或看中文电影对学汉语有帮助吗？', qVi: 'Bạn thấy nghe nhạc Trung hay xem phim Trung có giúp ích cho việc học tiếng Trung không?', ansHanzi: '非常有帮助。通过看电影，我可以学到地道的日常表达，同时也能锻炼自己的听力反应速度。', ansVi: 'Rất có ích. Qua việc xem phim, tôi học được cách diễn đạt tự nhiên hằng ngày và rèn phản xạ nghe.', tips: 'Nêu rõ quan điểm ngay câu đầu rồi giải thích lý do.' },
    { qHanzi: '请说一说你为什么想参加这次HSK3.0考试。', qVi: 'Hãy nói lý do bạn muốn tham gia kỳ thi HSK 3.0 lần này.', ansHanzi: '我参加HSK考试是为了检验自己的汉语水平，同时也希望能申请到去中国留学的奖学金。', ansVi: 'Tôi thi HSK để kiểm tra năng lực tiếng Trung của mình, đồng thời hy vọng xin được học bổng du học Trung Quốc.', tips: 'Sử dụng cấu trúc mục đích 为了...' },
    { qHanzi: '你认为好朋友应该具备哪些特点？', qVi: 'Bạn cho rằng một người bạn tốt nên có những phẩm chất nào?', ansHanzi: '我认为好朋友不仅要诚实守信，而且要在你遇到困难时愿意倾听和帮助你。', ansVi: 'Tôi cho rằng bạn tốt không chỉ trung thực giữ chữ tín mà còn sẵn sàng lắng nghe và giúp đỡ khi bạn gặp khó khăn.', tips: 'Dùng 不仅...而且... và từ vựng HSK 3 (诚实, 困难, 帮助).' },
    { qHanzi: '搬到一个新环境生活时，你怎么快速适应？', qVi: 'Khi chuyển tới một môi trường sống mới, làm sao để nhanh thích nghi?', ansHanzi: '我会先熟悉周边的交通和超市，然后主动跟邻居和同事打招呼，这样很快就能习惯新生活。', ansVi: 'Tôi sẽ làm quen giao thông, siêu thị xung quanh trước rồi chủ động chào hỏi hàng xóm và đồng nghiệp.', tips: 'Triển khai theo trình tự 先...然后...这样...' },
    { qHanzi: '你平时如何管理自己的学习时间，避免拖延？', qVi: 'Bạn quản lý thời gian học tập thế nào để tránh trì hoãn?', ansHanzi: '我每天早上都会列一张任务清单，把最重要的事情排在前面，每完成一项就打一个勾。', ansVi: 'Mỗi sáng tôi đều lập danh sách việc cần làm, xếp việc quan trọng lên đầu và đánh dấu khi xong.', tips: 'Kết hợp câu chữ 把 (把最重要的事情排在前面).' },
    { qHanzi: '你更喜欢在图书馆学习还是在家里学习？为什么？', qVi: 'Bạn thích học ở thư viện hay ở nhà hơn? Tại sao?', ansHanzi: '我更喜欢在图书馆学习，因为那里很安静，大家都在认真看书，学习气氛能让我更加专心。', ansVi: 'Tôi thích học ở thư viện hơn vì rất yên tĩnh, mọi người đều chăm chú nên giúp tôi tập trung hơn.', tips: 'Dùng mẫu câu so sánh ưu tiên 更喜欢...因为...' },
    { qHanzi: '请讲一件最近让你感到特别有成就感的事情。', qVi: 'Hãy kể một việc gần đây khiến bạn cảm thấy rất tự hào/có thành tựu.', ansHanzi: '上个月我第一次用汉语完整地给中国朋友介绍了一道越南菜，他全都听懂了，我特别有成就感。', ansVi: 'Tháng trước lần đầu tôi giới thiệu trọn vẹn một món ăn Việt bằng tiếng Trung cho bạn Trung Quốc và bạn ấy hiểu hết.', tips: 'Chú ý bổ ngữ kết quả 听懂了 và cấu trúc 第一次...' }
  ],
  4: [
    { qHanzi: '谈谈你对“终身学习”的看法，为什么毕业后还要继续学习？', qVi: 'Nêu quan điểm về việc "học tập suốt đời", vì sao tốt nghiệp rồi vẫn cần học tiếp?', ansHanzi: '社会变化得越来越快，新的知识和技术不断出现。只有坚持终身学习，我们才能跟上时代的步伐，在工作中保持竞争力。', ansVi: 'Xã hội thay đổi ngày càng nhanh. Chỉ có kiên trì học tập suốt đời chúng ta mới theo kịp thời đại và giữ được năng lực cạnh tranh.', tips: 'Dùng cấu trúc điều kiện 只有...才... để tăng sức thuyết phục.' },
    { qHanzi: '在团队合作中，如果大家意见不一致，应该怎么处理？', qVi: 'Trong làm việc nhóm, nếu mọi người bất đồng ý kiến thì nên xử lý thế nào?', ansHanzi: '大家应当先冷静地听取每个人的理由，然后客观比较各种方案的优缺点，最终选择对团队最有利的办法。', ansVi: 'Mọi người nên bình tĩnh lắng nghe lý do của từng người, rồi so sánh khách quan ưu nhược điểm để chọn phương án tốt nhất.', tips: 'Giữ ngữ điệu bình tĩnh, dùng từ vựng HSK 4 như 意见、客观、优缺点.' },
    { qHanzi: '现在很多年轻人工作压力很大，你有什么减压的好建议？', qVi: 'Hiện nay nhiều bạn trẻ áp lực công việc lớn, bạn có gợi ý giảm stress nào?', ansHanzi: '首先应该保证充足的睡眠，其次每周抽时间去运动或者大自然散步，和亲友聊聊天也是很好的减压方式。', ansVi: 'Trước tiên cần ngủ đủ giấc, tiếp theo mỗi tuần dành thời gian tập thể thao hoặc đi dạo, trò chuyện với người thân.', tips: 'Triển khai ý theo trình tự 首先...其次...' },
    { qHanzi: '网络购物给人们的生活带来了哪些改变？有哪些需要注意的地方？', qVi: 'Mua sắm trực tuyến mang lại thay đổi gì và cần lưu ý điều gì?', ansHanzi: '网购既节省了时间，又让我们有很多选择。不过在下单以前，最好仔细看看其他买家的评价，以免买到不合适的商品。', ansVi: 'Mua online vừa tiết kiệm thời gian vừa nhiều lựa chọn, nhưng trước khi đặt hàng nên xem kỹ đánh giá để tránh mua nhầm.', tips: 'Kết hợp 既...又... và liên từ chuyển ý 不过...' },
    { qHanzi: '请分享一次让你印象最深刻的旅行经历。', qVi: 'Hãy chia sẻ một trải nghiệm du lịch khiến bạn ấn tượng sâu sắc nhất.', ansHanzi: '去年夏天我去了古城旅游，那里的建筑保留得非常完整，当地人也非常热情，让我至今难忘。', ansVi: 'Mùa hè năm ngoái tôi đi du lịch cổ trấn, kiến trúc nơi đó bảo tồn rất nguyên vẹn và người dân rất nhiệt tình.', tips: 'Nêu thời gian, địa điểm, cảm nhận và kết thúc bằng 让我至今难忘.' },
    { qHanzi: '在信息化社会，阅读纸质书还有必要吗？说说你的看法。', qVi: 'Trong xã hội thông tin hóa, đọc sách giấy có còn cần thiết không? Nêu quan điểm của bạn.', ansHanzi: '虽然电子书携带方便，但阅读纸质书能减少电子屏幕对眼睛的刺激，也更容易让人静下心来深度思考，因此依然很有必要。', ansVi: 'Dù sách điện tử tiện mang theo nhưng đọc sách giấy đỡ hại mắt và dễ tập trung suy nghĩ sâu hơn nên vẫn rất cần thiết.', tips: 'Kết hợp 虽然...但... và kết luận bằng 因此...' },
    { qHanzi: '你觉得远程办公（在家工作）有哪些优点和挑战？', qVi: 'Bạn thấy làm việc từ xa có những ưu điểm và thách thức nào?', ansHanzi: '远程办公省去了每天上下班堵车的时间，但同时对个人自律要求很高，而且团队沟通有时不如面对面高效。', ansVi: 'Làm từ xa tiết kiệm thời gian kẹt xe nhưng đòi hỏi tính tự giác cao và trao đổi nhóm đôi khi kém hiệu quả hơn trực tiếp.', tips: 'Trình bày cân bằng 2 mặt: ưu điểm trước, hạn chế sau với 但同时...' },
    { qHanzi: '请谈谈保持良好作息习惯对学习效率的影响。', qVi: 'Hãy nói về ảnh hưởng của thói quen sinh hoạt điều độ tới hiệu quả học tập.', ansHanzi: '规律的作息能让大脑得到充分休息，白天记忆力和注意力都会明显提高；相反，经常熬夜会让人效率下降。', ansVi: 'Sinh hoạt điều độ giúp não nghỉ ngơi đầy đủ, trí nhớ và tập trung ban ngày tăng rõ rệt; ngược lại thức khuya làm giảm hiệu suất.', tips: 'Dùng từ nối đối lập 相反 (ngược lại) tăng điểm mạch lạc.' },
    { qHanzi: '你如何看待大学生在课余时间做兼职或实习？', qVi: 'Bạn nghĩ sao về việc sinh viên đi làm thêm hoặc thực tập ngoài giờ học?', ansHanzi: '在不影响学业的前提下，参加与专业相关的实习能提前积累社会经验，帮助大学生更清楚地规划职业方向。', ansVi: 'Trên tiền đề không ảnh hưởng việc học, thực tập đúng chuyên ngành giúp tích lũy kinh nghiệm và định hướng nghề nghiệp rõ hơn.', tips: 'Dùng cụm chuẩn HSK 4: 在...的前提下.' },
    { qHanzi: '环境保护与日常生活息息相关，你会给身边的人提什么建议？', qVi: 'Bảo vệ môi trường gắn liền đời sống hằng ngày, bạn sẽ khuyên mọi người điều gì?', ansHanzi: '我建议大家从节约水电、减少一次性塑料袋开始，短途出行尽量选择公交或步行，每个人的小小行动都能汇聚成大改变。', ansVi: 'Tôi khuyên mọi người bắt đầu từ tiết kiệm điện nước, giảm túi nhựa dùng một lần và đi xe buýt/đi bộ chặng ngắn.', tips: 'Chú ý cụm từ đẹp 从...开始 và 汇聚成大改变.' }
  ],
  5: [
    { qHanzi: '人工智能正在改变许多行业，你认为年轻人应该如何面对这种趋势？', qVi: 'Trí tuệ nhân tạo đang thay đổi nhiều ngành nghề, người trẻ nên đối mặt xu hướng này thế nào?', ansHanzi: '人工智能虽然代替了一部分重复性的工作，但也创造了许多新岗位。年轻人应当主动学习数字技能，同时培养创造力和批判性思维，把AI当作提高效率的工具。', ansVi: 'Dù AI thay thế một phần việc lặp lại nhưng cũng tạo nhiều vị trí mới. Người trẻ cần chủ động học kỹ năng số, rèn tư duy phản biện và coi AI là công cụ nâng cao hiệu suất.', tips: 'Thi Nói HSK 3.0 Cấp 5 cần luận điểm hai chiều 虽然...但是... và từ vựng học thuật.' },
    { qHanzi: '有人说“过程比结果更重要”，你同意这种说法吗？请说明理由。', qVi: 'Có người nói "quá trình quan trọng hơn kết quả", bạn có đồng ý không? Giải thích lý do.', ansHanzi: '我认为过程和结果同样重要。如果没有脚踏实地的努力过程，就很难取得理想的结果；而在奋斗的过程中积累的经验，往往比结果本身更有价值。', ansVi: 'Tôi cho rằng quá trình và kết quả đều quan trọng. Nếu không có nỗ lực bền bỉ khó đạt kết quả tốt, và kinh nghiệm tích lũy trong quá trình còn quý hơn kết quả.', tips: 'Trình bày 45–60 giây, cấu trúc mạch lạc: Lập trường -> Lập luận -> Kết luận.' },
    { qHanzi: '在保护传统文化与推进城市现代化之间，应该如何取得平衡？', qVi: 'Giữa bảo tồn văn hóa truyền thống và hiện đại hóa đô thị, nên cân bằng thế nào?', ansHanzi: '城市发展不能以牺牲传统文化为代价。政府可以在老城区保留具有历史意义的建筑，同时改善内部基础设施，使传统与现代和谐共存。', ansVi: 'Phát triển đô thị không thể đánh đổi văn hóa truyền thống. Có thể giữ lại kiến trúc lịch sử ở khu phố cổ đồng thời nâng cấp hạ tầng bên trong.', tips: 'Dùng cụm chuẩn Cấp 5: 以...为代价, 和谐共存.' },
    { qHanzi: '信息爆炸时代，我们应该怎样辨别网络信息的真伪？', qVi: 'Trong thời đại bùng nổ thông tin, làm sao phân biệt tin thật giả trên mạng?', ansHanzi: '面对网上各种信息，我们要保持理性思考，不要轻易相信未经证实的消息，应当从权威媒体和官方渠道交叉核实。', ansVi: 'Trước mọi thông tin trên mạng, cần giữ tư duy lý tính, không vội tin nguồn chưa kiểm chứng mà phải đối chiếu từ kênh chính thống.', tips: 'Nhấn mạnh 理性思考, 权威媒体, 交叉核实.' },
    { qHanzi: '请结合自身经历，谈谈坚持和自律给你带来了哪些改变。', qVi: 'Từ trải nghiệm bản thân, hãy chia sẻ sự kiên trì và tự giác đã thay đổi bạn ra sao.', ansHanzi: '以前我做事情常常半途而废，后来我开始每天制定明确的小目标并按时完成。一年下来，我的自律习惯不仅提高了学习成绩，也让我变得更加自信。', ansVi: 'Trước kia tôi hay bỏ dở giữa chừng, sau này mỗi ngày đặt mục tiêu nhỏ rõ ràng và hoàn thành đúng hạn. Sau một năm tôi tự tin và học tốt hơn hẳn.', tips: 'Dùng thành ngữ 半途而废 để làm nổi bật tương phản trước – sau.' },
    { qHanzi: '短视频的流行改变了人们的阅读习惯，你如何评价这一现象？', qVi: 'Sự phổ biến của video ngắn làm thay đổi thói quen đọc, bạn đánh giá hiện tượng này ra sao?', ansHanzi: '短视频能在碎片时间里快速传递实用知识，但也容易让人习惯浅层浏览而缺乏耐心阅读长文。我们应当主动控制观看时长，保留深度阅读的空间。', ansVi: 'Video ngắn truyền tải kiến thức nhanh trong thời gian rảnh nhưng dễ khiến người xem thiếu kiên nhẫn đọc bài dài, cần chủ động kiểm soát thời lượng.', tips: 'Dùng thuật ngữ HSK 5: 碎片时间, 浅层浏览, 深度阅读.' },
    { qHanzi: '在跨文化交流中，除了语言本身，还需要重视哪些因素？', qVi: 'Trong giao lưu đa văn hóa, ngoài ngôn ngữ ra còn cần coi trọng những yếu tố nào?', ansHanzi: '除了流利的语言，尊重彼此的风俗习惯、礼仪规范和思维方式同样关键。只有换位思考、求同存异，才能建立真正长久的信任与合作。', ansVi: 'Ngoài ngôn ngữ trôi chảy, tôn trọng phong tục, lễ nghi và tư duy của nhau cũng rất quan trọng; cần đặt mình vào vị trí đối phương và cầu đồng tồn dị.', tips: 'Dùng thành ngữ 求同存异 và cụm 换位思考.' },
    { qHanzi: '有人认为失败是成功之母，也有人害怕失败而不敢尝试，你怎么看？', qVi: 'Có người nói thất bại là mẹ thành công, người khác lại sợ thất bại không dám thử, bạn nghĩ sao?', ansHanzi: '害怕失败是人之常情，但如果因此止步不前，就会错失成长的机会。只要我们善于从挫折中总结教训并及时调整策略，失败最终会转化为宝贵的经验。', ansVi: 'Sợ thất bại là tâm lý thường tình, nhưng dừng bước sẽ mất cơ hội trưởng thành; biết rút kinh nghiệm và điều chỉnh chiến lược sẽ biến thất bại thành tài sản quý.', tips: 'Dùng cấu trúc học thuật 善于从...中总结教训 và 转化为...' },
    { qHanzi: '随着老龄化趋势加剧，社会和家庭可以采取哪些措施关爱老年人？', qVi: 'Khi xu hướng già hóa dân số tăng, xã hội và gia đình nên làm gì để chăm lo người cao tuổi?', ansHanzi: '一方面，社区应完善医疗照护与适老化公共设施；另一方面，子女再忙也要多抽出时间陪伴沟通，让老人在物质和精神上都感受到温暖。', ansVi: 'Một mặt cộng đồng cần hoàn thiện y tế và tiện ích thân thiện người già; mặt khác con cái cần dành thời gian trò chuyện để họ ấm áp cả vật chất lẫn tinh thần.', tips: 'Dùng cặp cấu trúc song song 一方面...另一方面...' },
    { qHanzi: '你认为高薪工作和个人兴趣之间，择业时应该如何权衡？', qVi: 'Giữa công việc lương cao và đam mê cá nhân, nên cân nhắc chọn nghề thế nào?', ansHanzi: '理想的状态是把兴趣发展成事业，但在现实中往往需要分阶段权衡。刚步入职场时可优先选择能快速成长的平台，积累实力后再逐步向热爱领域靠拢。', ansVi: 'Lý tưởng là biến đam mê thành sự nghiệp, nhưng thực tế nên cân nhắc theo giai đoạn: mới đi làm chọn môi trường học nhanh, tích lũy đủ lực rồi tiến tới lĩnh vực yêu thích.', tips: 'Trình bày mạch lạc, dùng từ vựng Cấp 5: 权衡, 步入职场, 积累实力.' }
  ]
};

function buildSpeakingSkillsForLevel(
  lv: number,
  vocabList: VocabEntry[],
  grammarList: GrammarEntry[],
  examsList: ExamEntry[],
  no7zList: No7zSkillSentence[],
  startId: number
): SpeakingExerciseInput[] {
  const results: SpeakingExerciseInput[] = [];
  const lvVocab = vocabList.filter((v) => v.hskLevel === lv && v.exampleHanzi && v.exampleHanzi.trim().length >= 5);
  const lvGrammars = grammarList.filter((g) => g.hskLevel === lv && g.examplesJson?.[0]?.hanzi);
  const lvExamSpeak = examsList
    .filter((e) => e.level === lv)
    .flatMap((e) => e.questions.filter((q) => q.questionType === 'speaking'));

  let curId = startId;

  // 15 bài: Đọc theo câu mẫu chuẩn HSK 3.0 (kết hợp no7z + từ vựng HSK 3.0)
  for (let i = 0; i < 15; i++) {
    const n7 = no7zList.length > 0 && i % 2 === 0 ? no7zList[(i * 7 + lv * 5) % no7zList.length] : null;
    const v = lvVocab[(i * 11 + lv * 3) % Math.max(1, lvVocab.length)];
    const exH = n7?.chinese || v?.exampleHanzi?.trim() || '我每天都很认真地学习汉语。';
    const exPy = n7?.pinyin || v?.examplePinyin?.trim() || makePinyin(exH);
    const exVi = n7
      ? `Câu chuẩn HSK 3.0 (Chủ đề: ${n7.topicVi}). Hãy đọc trôi chảy, rõ thanh điệu.`
      : v?.exampleVi?.trim() || `Câu mẫu với từ "${v?.hanzi || '汉语'}" (${v?.meaning || 'tiếng Trung'}).`;
    results.push({
      id: curId++,
      hskLevel: lv,
      taskType: 'Đọc theo câu mẫu',
      title: `Đọc chuẩn thanh điệu #${String(i + 1).padStart(2, '0')}: ${n7 ? n7.topicVi : v?.hanzi || 'HSK ' + lv}`,
      promptHanzi: exH,
      promptPinyin: exPy,
      promptVi: exVi,
      sampleAnswer: exH,
      samplePinyin: exPy,
      sampleVi: exVi,
      tips: n7
        ? `Câu chuẩn đại cương HSK 3.0 (2025) thuộc chủ đề "${n7.topicVi}". Chú ý ngắt nhịp và thanh điệu chuẩn.`
        : `Chú ý thanh điệu từ khóa "${v?.hanzi || ''}" (${v?.pinyin || ''}) và ngắt nghỉ tự nhiên.`
    });
  }

  // 12 bài: Nghe & Nhắc lại chuẩn HSK 3.0 (từ 12 bộ đề thi + no7z)
  for (let i = 0; i < 12; i++) {
    const examSp = lvExamSpeak[i];
    const n7 = no7zList.length > 0 ? no7zList[(i * 13 + 9) % no7zList.length] : null;
    const gr = lvGrammars[(i * 7 + 2) % Math.max(1, lvGrammars.length)];
    const targetH = examSp?.answerText?.trim() || n7?.chinese || gr?.examplesJson?.[0]?.hanzi || '每天坚持练习听力很有帮助。';
    const targetPy = examSp?.pinyin?.trim() || n7?.pinyin || makePinyin(targetH);
    const targetVi = n7
      ? `Nghe và nhắc lại trọn vẹn câu chuẩn HSK 3.0 Cấp ${lv} (Chủ đề: ${n7.topicVi}).`
      : gr?.examplesJson?.[0]?.vi || `Nhắc lại chính xác câu chuẩn HSK 3.0 Cấp ${lv}.`;
    results.push({
      id: curId++,
      hskLevel: lv,
      taskType: 'Nghe & Nhắc lại',
      title: `Nghe nhắc lại chuẩn 3.0 #${String(i + 1).padStart(2, '0')}`,
      promptHanzi: targetH,
      promptPinyin: targetPy,
      promptVi: targetVi,
      sampleAnswer: targetH,
      samplePinyin: targetPy,
      sampleVi: targetVi,
      tips: 'Bấm Nghe câu mẫu 1–2 lần, ghi nhớ cụm từ chính rồi bấm Micro nói lại trọn vẹn cả câu.'
    });
  }

  // 10 bài: Trả lời câu hỏi nhanh & Trình bày quan điểm (theo đúng khung HSK 3.0)
  const qaItems = SPEAKING_QA_BANK[lv] || SPEAKING_QA_BANK[3];
  for (let i = 0; i < qaItems.length; i++) {
    const qa = qaItems[i];
    results.push({
      id: curId++,
      hskLevel: lv,
      taskType: lv >= 3 && i >= 4 ? 'Trình bày quan điểm' : 'Trả lời câu hỏi',
      title: `${lv >= 3 ? 'Thi Nói HSK 3.0' : 'Phản xạ giao tiếp'} #${String(i + 1).padStart(2, '0')}`,
      promptHanzi: qa.qHanzi,
      promptPinyin: makePinyin(qa.qHanzi),
      promptVi: qa.qVi,
      sampleAnswer: qa.ansHanzi,
      samplePinyin: makePinyin(qa.ansHanzi),
      sampleVi: qa.ansVi,
      tips: qa.tips
    });
  }

  // 13 bài: Đặt câu nói mở rộng với điểm Ngữ pháp HSK 3.0 (-> tổng 50 bài/cấp!)
  for (let i = 0; i < 13; i++) {
    const gr = lvGrammars[(i * 5 + 1) % Math.max(1, lvGrammars.length)];
    const sampleH = gr?.examplesJson?.[0]?.hanzi || '虽然有点儿难，但是我会继续努力。';
    const samplePy = gr?.examplesJson?.[0]?.pinyin || makePinyin(sampleH);
    const sampleVi = gr?.examplesJson?.[0]?.vi || 'Nói một câu hoàn chỉnh áp dụng mẫu ngữ pháp đã học.';
    const cleanTitle = (gr?.title || `Ngữ pháp HSK ${lv}`).replace(/^HSK \d+ · /, '');
    results.push({
      id: curId++,
      hskLevel: lv,
      taskType: 'Nói theo cấu trúc',
      title: `Vận dụng nói #${String(i + 1).padStart(2, '0')}: ${cleanTitle}`,
      promptHanzi: `Hãy nói 1–2 câu tiếng Trung dùng cấu trúc: ${gr?.formula || cleanTitle}`,
      promptPinyin: '',
      promptVi: `${gr?.summary || 'Luyện nói hoàn chỉnh theo ngữ pháp chuẩn HSK 3.0.'} (Gợi ý: "${sampleVi}")`,
      sampleAnswer: sampleH,
      samplePinyin: samplePy,
      sampleVi: sampleVi,
      tips: `Sử dụng đúng công thức "${gr?.formula || cleanTitle}", phát âm tròn chữ để Micro nhận diện chính xác.`
    });
  }

  return results;
}

async function main() {
  const vocabPath = path.resolve(__dirname, '../data/hsk1-5.json');
  const vocabList: VocabEntry[] = fs.existsSync(vocabPath)
    ? (JSON.parse(fs.readFileSync(vocabPath, 'utf8')) as VocabEntry[])
    : [];
  const vocabMap = new Map<string, VocabEntry>();
  for (const v of vocabList) {
    if (!vocabMap.has(v.hanzi)) vocabMap.set(v.hanzi, v);
  }

  const grammarPath = path.resolve(__dirname, '../data/hsk1-5-grammar.json');
  const grammarList: GrammarEntry[] = fs.existsSync(grammarPath)
    ? (JSON.parse(fs.readFileSync(grammarPath, 'utf8')) as GrammarEntry[])
    : [];

  const examsPath = path.resolve(__dirname, '../data/hsk1-5-exams.json');
  const examsList: ExamEntry[] = fs.existsSync(examsPath)
    ? (JSON.parse(fs.readFileSync(examsPath, 'utf8')) as ExamEntry[])
    : [];

  const no7zPath = path.resolve(__dirname, '../data/no7z-hsk30-sentences.json');
  const no7zByLevel: Record<string, No7zSkillSentence[]> = fs.existsSync(no7zPath)
    ? (JSON.parse(fs.readFileSync(no7zPath, 'utf8')) as Record<string, No7zSkillSentence[]>)
    : {};

  const listening: ListeningItemInput[] = RAW_LISTENING.map((item) => ({
    title: item.title,
    hskLevel: item.hskLevel,
    audioText: item.audioText,
    audioUrl: null,
    pinyin: makePinyin(item.audioText),
    translation: item.translation,
    questionsJson: item.questionsJson
  }));

  const reading: ReadingItemInput[] = RAW_READING.map((item) => ({
    title: item.title,
    hskLevel: item.hskLevel,
    paragraphsJson: buildSegmentedParagraphs(item.paragraphs, vocabMap, EXTRA_GLOSS),
    questionsJson: item.questionsJson
  }));

  const writing: WritingPromptInput[] = [...WRITING_PROMPTS];
  const speaking: SpeakingExerciseInput[] = [];

  for (let lv = 1; lv <= 5; lv++) {
    const lvNo7z = no7zByLevel[String(lv)] || [];
    const { extraListening, extraReading, extraWriting } = buildExtraSkillsForLevel(
      lv,
      vocabList,
      vocabMap,
      grammarList,
      examsList,
      lvNo7z
    );
    listening.push(...extraListening);
    reading.push(...extraReading);
    writing.push(...extraWriting);
    speaking.push(...buildSpeakingSkillsForLevel(lv, vocabList, grammarList, examsList, lvNo7z, speaking.length + 1));
  }

  const outDir = path.resolve(__dirname, '../data');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'hsk1-5-skills.json');
  fs.writeFileSync(
    outPath,
    JSON.stringify({ listening, reading, writing, speaking }, null, 2),
    'utf8'
  );
  console.log(
    `[HSK Skills Import] Saved ${listening.length} listening, ${reading.length} reading, ${writing.length} writing, ${speaking.length} speaking exercises to ${outPath}`
  );

  // Sync idempotently into PostgreSQL preserving existing IDs
  const existingL = await prisma.listeningExercise.findMany();
  const lMap = new Map(existingL.map((x) => [x.title, x.id]));
  for (const l of listening) {
    const existingId = lMap.get(l.title);
    if (existingId) {
      await prisma.listeningExercise.update({
        where: { id: existingId },
        data: {
          title: l.title,
          hskLevel: l.hskLevel,
          audioText: l.audioText,
          audioUrl: l.audioUrl ?? null,
          pinyin: l.pinyin,
          translation: l.translation,
          questionsJson: l.questionsJson as any
        }
      });
    } else {
      const created = await prisma.listeningExercise.create({
        data: {
          title: l.title,
          hskLevel: l.hskLevel,
          audioText: l.audioText,
          audioUrl: l.audioUrl ?? null,
          pinyin: l.pinyin,
          translation: l.translation,
          questionsJson: l.questionsJson as any
        }
      });
      lMap.set(l.title, created.id);
    }
  }

  const existingR = await prisma.readingExercise.findMany();
  const rMap = new Map(existingR.map((x) => [x.title, x.id]));
  for (const r of reading) {
    const existingId = rMap.get(r.title);
    if (existingId) {
      await prisma.readingExercise.update({
        where: { id: existingId },
        data: {
          title: r.title,
          hskLevel: r.hskLevel,
          paragraphsJson: r.paragraphsJson as any,
          questionsJson: r.questionsJson as any
        }
      });
    } else {
      await prisma.readingExercise.create({
        data: {
          title: r.title,
          hskLevel: r.hskLevel,
          paragraphsJson: r.paragraphsJson as any,
          questionsJson: r.questionsJson as any
        }
      });
    }
  }

  const existingW = await prisma.writingPrompt.findMany();
  const wMap = new Map(existingW.map((x) => [x.title, x.id]));
  for (const w of writing) {
    const existingId = wMap.get(w.title);
    if (existingId) {
      await prisma.writingPrompt.update({ where: { id: existingId }, data: w });
    } else {
      await prisma.writingPrompt.create({ data: w });
    }
  }

  const [lCounts, rCounts, wCounts] = await Promise.all([
    prisma.listeningExercise.groupBy({ by: ['hskLevel'], _count: { _all: true }, orderBy: { hskLevel: 'asc' } }),
    prisma.readingExercise.groupBy({ by: ['hskLevel'], _count: { _all: true }, orderBy: { hskLevel: 'asc' } }),
    prisma.writingPrompt.groupBy({ by: ['hskLevel'], _count: { _all: true }, orderBy: { hskLevel: 'asc' } })
  ]);

  console.log('[HSK Skills Import] Summary by HSK Level:');
  for (let lv = 1; lv <= 5; lv++) {
    const lc = lCounts.find((x) => x.hskLevel === lv)?._count._all ?? 0;
    const rc = rCounts.find((x) => x.hskLevel === lv)?._count._all ?? 0;
    const wc = wCounts.find((x) => x.hskLevel === lv)?._count._all ?? 0;
    console.log(`  HSK ${lv}: ${lc} Nghe · ${rc} Đọc · ${wc} Viết`);
  }
}

main()
  .catch((err) => {
    console.error('[HSK Skills Import] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
