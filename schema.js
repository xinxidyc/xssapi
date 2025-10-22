export const users = {
  id: { type: Number, index: true },
  username: { type: String, required: false },
  password: { type: String, required: false },
  age: { type: Number, required: false },
  red: { type: Number, default: 0 },
  blue: { type: Number, default: 0 },
  tgc: { type: String, default: '' },  // 新增 tgc 字段
  exchangePassword: { type: String, default: '' }
};

export const share = {
  id: { type: Number, index: true },
  description: { type: String },
  designer: { type: String, required: false },
  code: { type: String, required: false },
  shared: { type: Number, required: false, default: 0 },
};