# Bank Tracker · 个人账本

[English](README.md)

在自己电脑上运行的记账工具：通过 Plaid 导入加拿大银行的交易，自动分类，按月统计收支。

这个仓库是模板，不含任何账户或真实交易。每个人运行自己的一份，用自己的 Plaid 密钥连接自己的银行，数据只保存在自己的电脑上。

## 先看看效果

需要 Node.js 22.13 或更高版本。

```sh
npm install
npm run dev
```

打开 <http://127.0.0.1:3000>，点「预览演示数据」。这一步不需要密钥，里面全是虚构数据。

## 用测试银行试一遍（Sandbox）

1. 注册 [Plaid 账号](https://dashboard.plaid.com/signup)，在 [Developers > Keys](https://dashboard.plaid.com/developers/keys) 找到 client ID 和 **Sandbox** secret。
2. 运行 `cp .env.example .env`，填入 `PLAID_CLIENT_ID` 和 `PLAID_SECRET`。
3. 重新运行 `npm run dev`，点「添加银行账户」，任选一家加拿大银行，用 `user_good` / `pass_good` 登录。

Sandbox 里不要输入真实的网银密码。

## 连接自己的银行（真实账户）

1. 在 Plaid Dashboard 确认你的账号有加拿大 **Transactions** 的 Production 或 Trial 权限，并看清能连接几家银行。断开银行后，名额不一定会退还。
2. 运行 `cp .env.example .env.production.local`，然后填写：

   ```
   PLAID_CLIENT_ID=你的 client ID
   PLAID_SECRET=你的 Production secret
   PLAID_ENV=production
   ALLOW_REAL_ACCOUNTS=true
   PLAID_TRIAL_CONFIRMED=true
   ```

3. 构建并启动，然后点「添加银行账户」，在 Plaid 窗口里登录银行：

   ```sh
   npm run build
   npm start
   ```

Mac 用户也可以双击「启动账本.command」启动，双击「停止账本.command」关闭。

目前只用真实账户测试过 BMO 和 CIBC。有些银行使用 OAuth 授权，可能需要在 Plaid Dashboard 里额外设置，见 [Plaid 的 OAuth 说明](https://plaid.com/docs/link/oauth/)。

## 导入对账单

可以导入网银下载的 CSV 或 PDF 对账单，补充更早的交易。解析规则是按 BMO 和 CIBC 的格式写的，其他银行请先核对预览再导入。

## 保护好自己的数据

- 不要提交 `.env`、`.env.production.local` 和 `.data/`，它们已在 `.gitignore` 里。
- 不要部署到公网。应用没有登录功能，知道网址的人都能看到你的交易。
- 备份时要连同 `.data/key` 一起备份，丢了它就需要重新授权银行。
- 写测试时请用编造的金额，不要复制自己的账单。

## 许可证

[MIT](LICENSE)：可以自由使用、修改和分发，保留版权声明即可。
