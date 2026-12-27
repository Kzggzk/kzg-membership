/**
 * KZG 会员站配置文件
 *
 * 注意：
 * 1. SUPABASE_URL 或 SUPABASE_ANON_KEY 任一为空时，全站自动进入「降级模式」。
 * 2. 严禁在此文件写入 service_role key，仅允许填写公开的 anon public key。
 * 3. CONTACT_EMAIL 用于降级模式下的意向登记邮件兜底及隐私咨询联系。
 */
window.KZG_CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  CONTACT_EMAIL: "kzg6886@muse.ai"
};
