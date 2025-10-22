const express = require('express');
const session = require('express-session');
const cors = require('cors');
const axios = require('axios');
const mongoose = require('mongoose');
const { users, share } = require('./schema');
const CryptoJS = require('crypto-js');

const app = express();
const PORT = process.env.PORT || 3000;
app.use(express.json());

// MongoDB 连接
mongoose.connect('mongodb://admin:123456@localhost:27017/xsstab', {
  authSource: 'admin'
}).then(() => {
  console.log('MongoDB 连接成功');
}).catch(err => {
  console.error('MongoDB 连接失败:', err);
});

// 用户模型
const userSchema = new mongoose.Schema(users, {
  timestamps: true
});

const User = mongoose.model('user', userSchema, 'user');


const shareSchema = new mongoose.Schema(share, {
  timestamps: true
});

const Share = mongoose.model('share', shareSchema, 'share');
// 鉴权拦截器：除登录外，所有接口都要求 header 携带 username、tgc(兼容 gtc) 并与数据库一致
app.use(async (req, res, next) => {
  // 放行预检与登录接口
  if (req.method === 'OPTIONS' || req.path === '/api/login') return next();

  const username = decodeURIComponent(req.get('username'));
  // 新增：优先读取 tgc，兼容旧的 gtc
  const token = req.get('tgc');

  if (!username || !token) {
    return res.status(405).json({ success: false, message: '请先登录' });
  }

  try {
    // 新增：按 tgc 或 gtc 任一匹配
    const exists = await User.exists({
      username,
      tgc: token,
    });
    if (!exists) {
      return res.status(405).json({ success: false, message: '请先登录' });
    }
    return next();
  } catch (err) {
    console.error('鉴权拦截错误:', err);
    return res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// 中间件配置
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({
      success: false,
      message: '请输入用户名和密码',
    });
  }

  try {
    const exists = await User.find({ username, password });
    // 修正：校验查询结果为空
    if (!exists || exists.length === 0) {
      return res.status(401).json({
        success: false,
        message: '用户名或密码错误'
      });
    }
    const userdata = exists[0];

    // 新增：生成唯一 tgc，更新到数据库并写入 Cookie
    const tgc = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
    await User.updateOne({ _id: userdata._id }, { $set: { tgc } });

    const cookieOptions = {
      httpOnly: false,
      sameSite: 'lax',
      secure: false,
      maxAge: 24 * 60 * 60 * 1000
    };
    res.cookie('tgc', tgc, cookieOptions);
    res.cookie('username', userdata.username, cookieOptions);

    return res.json({ 
      success: true,
      message: '登入成功',
      user: {
        id: userdata.id,
        username: userdata.username,
        // 可选：返回新生成的 tgc（若前端需要）
        tgc
        // 保留历史字段（如有需要可继续返回 gtc）
        // gtc: userdata.gtc || ''
      }
    });
  } catch (err) {
    console.error('登录错误:', err);
    return res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// 登出接口
app.post('/api/logout', (req, res) => {
    res.clearCookie('tgc');
    res.clearCookie('username');
    res.json({
      success: true,
      message: '登出成功'
    });
});

app.get('/api/userinfo', async (req, res) => {
    try {
       const username = decodeURIComponent(req.get('username'));
        const token = req.get('tgc');

        if (!username || !token) {
            return res.status(401).json({ success: false, message: '未登录' });
        }

        const user = await User.findOne({ username, tgc: token }).lean();
            if (!user) {
                return res.status(401).json({ success: false, message: '未登录' });
            }

            return res.json({
                success: true,
                user: {
                  id: user.id,
                  username: user.username,
                  age: user.age,
                  red: user.red || 0,
                  blue: user.blue || 0,
                }
            });
    }catch (err) {
      console.error('获取用户信息错误:', err);
      return res.status(500).json({ success: false, message: '服务器错误' });
    }
});

app.post('/api/blueExchange', async (req, res) => {
    try {
       const username = decodeURIComponent(req.get('username'));
       // 新增：优先读取 tgc，兼容旧的 gtc
       const token = req.get('tgc');
       const {from, to, amount} = req.body;

        const user = await User.findOne({ username, tgc: token }).lean();
        if (user.id !== from) {
          return res.status(500).json({ success: false, message: '您的操作不被允许' });
        }
        // 检查余额是否足够
        if ((user.blue || 0) < amount) {
          return res.status(400).json({ success: false, message: '蓝宝石余额不足' });
        }
        
        // 检查接收者是否存在
        const user1 = await User.findOne({ id: to }).lean();
        if (!user1) {
          return res.status(400).json({ success: false, message: '接收者不存在' });
        }

        await User.updateOne({ id: from }, { $inc: { blue: -amount } });
        await User.updateOne({ id: to }, { $inc: { blue: amount } });

        return res.json({ success: true, message: '蓝宝石交易成功' });
    }catch (err) {
      console.error('蓝宝石交易错误:', err);
      return res.status(500).json({ success: false, message: '服务器错误' });
    }
});

const secret = 'sdfferknkjd';
const decrypt = (encryptedText) => {
  try {
    const decrypted = CryptoJS.AES.decrypt(encryptedText, secret).toString(CryptoJS.enc.Utf8);
    return decrypted;
  } catch (error) {
    console.error('解密失败:', error);
    return encryptedText;
  }
}
app.post('/api/redExchange', async (req, res) => {
    try {
       const username = decodeURIComponent(req.get('username'));
       // 新增：优先读取 tgc，兼容旧的 gtc
       const token = req.get('tgc');
       const {from, to, amount, password} = req.body;
       const exchangePassword = decrypt(password);
       console.log('解密后的交易密码:', exchangePassword);
        const user = await User.findOne({ username, tgc: token }).lean();
        if (user.id !== from) {
          return res.status(500).json({ success: false, message: '您的操作不被允许' });
        }
        if (user.exchangePassword !== exchangePassword) {
          return res.status(500).json({ success: false, message: '密码错误' });
        }
        await User.updateOne({ id: from }, { $inc: { red: -Number(amount) } });
        await User.updateOne({ id: to }, { $inc: { red: Number(amount) } });

        return res.json({ success: true, message: '红宝石交易成功' });
    }catch (err) {
      console.error('获取用户信息错误:', err);
      return res.status(500).json({ success: false, message: '服务器错误' });
    }
});

app.get('/api/otherUser', async (req, res) => {
    try {
       const username = decodeURIComponent(req.get('username'));

        const users = await User.find({ username: { $ne: username } }).lean();
        return res.json({
            success: true,
            users
        });

    }catch (err) {
      console.error('获取用户信息错误:', err);
      return res.status(500).json({ success: false, message: '服务器错误' });
    }
});

app.post('/api/share', async (req, res) => {
    try {
       const {id, code, designer, description} = req.body;

        await Share.create({ id, code, designer, description });

        return res.json({ success: true, message: '分享成功' });
    }catch (err) {
      console.error('获取用户信息错误:', err);
      return res.status(500).json({ success: false, message: '操作失败' });
    }
});

app.post('/api/deleteShare', async (req, res) => {
  try {
    const { id } = req.body;
    await Share.deleteOne({ id });
    return res.json({ success: true, message: '删除成功' });
  } catch (err) {
    console.error('删除分享信息错误:', err);
    return res.status(500).json({ success: false, message: '操作失败' });
  }
})

app.post('/api/shareObject', async (req, res) => {
  try {
    const { id } = req.body;
    await Share.updateOne({ id },{ $inc: { shared: 1 } });
    return res.json({ success: true, message: '分享成功' });
  } catch (err) {
    console.error('删除分享信息错误:', err);
    return res.status(500).json({ success: false, message: '操作失败' });
  }
})



app.get('/api/getShare', async (req, res) => {
  try {
    const shares = await Share.find().lean();
    return res.json({ success: true, list: shares });
  } catch (err) {
    console.error('获取分享信息错误:', err);
    return res.status(500).json({ success: false, message: '操作失败' });
  }
});

app.post('/api/create', async (req, res) => {
  try {
    const { prompt, designer, description } = req.body;
    const payload = {
        model: 'qwen-plus',
        input: {
          messages: [
            {
              role: 'system',
              content: "你是一个开发人员，专注于编写高质量的代码。请根据用户的提示生成相应的代码片段。代码以字符串形式返回，不要包含任何解释。"
            },
            {
              role: 'system',
              content: "使用的是babylonjs库,你只提供该库里已经存在的几种3D模型，请勿使用其他模型。生成物体的位置一定是new BABYLON.Vector3(0, 4.1, 0)，不可以改变，双引号用#号代替。除了逗号和分号，不要出现其他符号。生成好后去掉所有\\"
            },
            {
              role: 'system',
              content: `生成的代码片段，请参照以下代码：\nconst sphere = BABYLON.MeshBuilder.CreateSphere("redSphere", {diameter: 2}, scene);
              sphere.position = new BABYLON.Vector3(0, 4.1, 0);
              const sphereMaterial = new BABYLON.StandardMaterial("sphereMaterial", scene);
              sphereMaterial.diffuseColor = new BABYLON.Color3(1, 0, 0);
              sphereMaterial.specularColor = new BABYLON.Color3(0.5, 0.5, 0.5);
              sphere.material = sphereMaterial;`
            },
            {
              role: 'user',
              content: prompt
            }
          ]
        },
        parameters: {
          max_tokens: 1000,
          temperature: 0.7,
          top_p: 0.9
        }
      };

      const response = await axios.post('https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation', payload, {
        headers: {
          'Authorization': `Bearer {your-api-key}`,
          'Content-Type': 'application/json',
        }
      });
      const generatedCode = response.data.output.text;
      // console.log('生成的代码片段:', generatedCode);
      const shareCount = await Share.countDocuments();
      const id = shareCount + 1;
      await Share.create({ id, code: generatedCode, designer, description });

    return res.json({ success: true, message: '操作成功', code: generatedCode});
  } catch (err) {
    console.error('删除分享信息错误:', err);
    return res.status(500).json({ success: false, message: '操作失败' });
  }
})

app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
});
