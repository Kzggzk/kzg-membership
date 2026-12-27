/* ==========================================================================
   KZG 会员站 v1 全站共用前端逻辑
   职责：
   1. Supabase 客户端初始化与降级模式判断
   2. 顶部导航登录态切换与退出登录
   3. 安全跳转白名单（next）与来源归因（?src=...）
   4. auth / join / member / index / benefits 各页交互逻辑
   ========================================================================== */

(function () {
  "use strict";

  var SHORT_DISCLAIMER =
    "本站内容为宏观、行业与全球市场的框架与信息整理，仅供学习参考，不构成任何投资建议。";

  var CATEGORY_LABELS = {
    macro: "宏观框架",
    industry: "行业梳理",
    global: "全球市场"
  };

  var TIER_LABELS = {
    half_year: "半年卡（意向登记）",
    annual: "年卡（意向登记）"
  };

  var STATUS_LABELS = {
    new: "已登记，待联系",
    contacted: "已跟进联系",
    closed: "已归档"
  };

  var ALLOWED_NEXT_PAGES = {
    "index.html": true,
    "benefits.html": true,
    "join.html": true,
    "member.html": true,
    "privacy.html": true
  };

  var config = window.KZG_CONFIG || {
    SUPABASE_URL: "",
    SUPABASE_ANON_KEY: "",
    CONTACT_EMAIL: "kzg6886@muse.ai"
  };

  var supabaseClient = null;
  var currentSession = null;

  /* ---------- 基础工具 ---------- */

  function isDegraded() {
    var url = typeof config.SUPABASE_URL === "string" ? config.SUPABASE_URL.trim() : "";
    var key = typeof config.SUPABASE_ANON_KEY === "string" ? config.SUPABASE_ANON_KEY.trim() : "";
    return !url || !key;
  }

  function getContactEmail() {
    return typeof config.CONTACT_EMAIL === "string" && config.CONTACT_EMAIL.trim()
      ? config.CONTACT_EMAIL.trim()
      : "kzg6886@muse.ai";
  }

  function initSupabase() {
    if (isDegraded()) {
      return null;
    }
    if (!window.supabase || typeof window.supabase.createClient !== "function") {
      return null;
    }
    if (!supabaseClient) {
      supabaseClient = window.supabase.createClient(
        config.SUPABASE_URL.trim(),
        config.SUPABASE_ANON_KEY.trim()
      );
    }
    return supabaseClient;
  }

  function getQueryParam(name) {
    try {
      return new URLSearchParams(window.location.search).get(name);
    } catch (_) {
      return null;
    }
  }

  function sanitizeNext(rawNext, fallback) {
    var defaultTarget = fallback || "member.html";
    if (!rawNext || typeof rawNext !== "string") {
      return defaultTarget;
    }
    var trimmed = rawNext.trim();
    if (
      trimmed.indexOf("://") !== -1 ||
      trimmed.indexOf("//") === 0 ||
      trimmed.indexOf("\\") !== -1 ||
      trimmed.indexOf(":") !== -1
    ) {
      return defaultTarget;
    }

    var parts = trimmed.split("?");
    var file = parts[0];
    var query = parts[1] || "";

    if (!ALLOWED_NEXT_PAGES[file]) {
      return defaultTarget;
    }

    if (file === "join.html" && query) {
      var params = new URLSearchParams(query);
      var tier = params.get("tier");
      if (tier === "half_year" || tier === "annual") {
        return "join.html?tier=" + encodeURIComponent(tier);
      }
      return "join.html";
    }

    return file;
  }

  function captureSourceAttribution() {
    var src = getQueryParam("src");
    if (src && /^[a-zA-Z0-9_-]{1,32}$/.test(src)) {
      try {
        sessionStorage.setItem("kzg_source", src);
      } catch (_) {
        // 隐私模式下忽略存储异常
      }
    }
  }

  function getStoredSource() {
    try {
      return sessionStorage.getItem("kzg_source") || "";
    } catch (_) {
      return "";
    }
  }

  function formatDate(isoStr) {
    if (!isoStr) {
      return "—";
    }
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) {
      return "—";
    }
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function showNotice(el, message, isError) {
    if (!el) return;
    el.hidden = false;
    el.classList.toggle("notice--error", Boolean(isError));
    el.classList.toggle("notice--success", !isError);
    el.textContent = message;
  }

  function hideEl(el) {
    if (el) el.hidden = true;
  }

  function showEl(el) {
    if (el) el.hidden = false;
  }

  function setFormDisabled(form, disabled) {
    if (!form) return;
    form.classList.toggle("is-disabled", disabled);
    var controls = form.querySelectorAll("input, select, textarea, button");
    controls.forEach(function (ctrl) {
      ctrl.disabled = disabled;
    });
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error("copy failed"));
      } catch (err) {
        reject(err);
      }
    });
  }

  function mapAuthError(err) {
    if (!err) return "操作失败，请稍后重试。";
    var msg = (err.message || "").toLowerCase();
    if (msg.indexOf("invalid login credentials") !== -1) {
      return "邮箱或密码错误，请核对后重试。";
    }
    if (msg.indexOf("email not confirmed") !== -1) {
      return "该邮箱尚未完成验证，请先查收验证邮件并点击确认链接。";
    }
    if (msg.indexOf("user already registered") !== -1) {
      return "该邮箱已注册，请直接切换到「登录」。";
    }
    if (msg.indexOf("password") !== -1 && msg.indexOf("6") !== -1) {
      return "密码长度至少需要 8 位，请重新设置。";
    }
    if (msg.indexOf("fetch") !== -1 || msg.indexOf("network") !== -1) {
      return "网络异常，请检查网络连接后重试。";
    }
    return "请求未能完成，请稍后重试。";
  }

  /* ---------- 全站导航登录态 ---------- */

  function updateNavigation(session) {
    currentSession = session || null;
    var isLoggedIn = Boolean(currentSession);

    document.querySelectorAll("[data-nav-guest]").forEach(function (el) {
      el.hidden = isLoggedIn;
    });
    document.querySelectorAll("[data-nav-member]").forEach(function (el) {
      el.hidden = !isLoggedIn;
    });
    document.querySelectorAll("[data-nav-logout]").forEach(function (el) {
      el.hidden = !isLoggedIn;
    });

    // 落地页首屏按钮在已登录时切换为「进入专享区」
    var heroCta = document.querySelector("[data-hero-cta]");
    if (heroCta) {
      if (isLoggedIn) {
        heroCta.textContent = "进入专享区";
        heroCta.setAttribute("href", "member.html");
      } else {
        heroCta.textContent = "免费注册";
        heroCta.setAttribute("href", "auth.html");
      }
    }

    // 权益页免费层按钮在已登录时切换为「进入专享区」
    var freeTierCta = document.querySelector("[data-free-tier-cta]");
    if (freeTierCta) {
      if (isLoggedIn) {
        freeTierCta.textContent = "进入专享区";
        freeTierCta.setAttribute("href", "member.html");
      } else {
        freeTierCta.textContent = "免费注册";
        freeTierCta.setAttribute("href", "auth.html");
      }
    }
  }

  function bindLogoutButtons(client) {
    document.querySelectorAll("[data-nav-logout], [data-logout-btn]").forEach(function (btn) {
      if (btn.dataset.logoutBound) return;
      btn.dataset.logoutBound = "1";
      btn.addEventListener("click", function () {
        if (!client) {
          window.location.href = "index.html";
          return;
        }
        btn.disabled = true;
        client.auth.signOut().finally(function () {
          window.location.href = "index.html";
        });
      });
    });
  }

  /* ---------- 页面逻辑：auth.html ---------- */

  function initAuthPage(client, session) {
    var degradedBanner = document.getElementById("auth-degraded-notice");
    var contextNotice = document.getElementById("auth-context-notice");
    var feedbackBox = document.getElementById("auth-feedback");
    var signedInPanel = document.getElementById("auth-signed-in-panel");
    var signedInEmail = document.getElementById("auth-signed-in-email");
    var authFormsWrap = document.getElementById("auth-forms-wrap");

    var tabLogin = document.getElementById("tab-login");
    var tabRegister = document.getElementById("tab-register");
    var loginForm = document.getElementById("login-form");
    var registerForm = document.getElementById("register-form");
    var resetForm = document.getElementById("reset-form");
    var updatePwdForm = document.getElementById("update-password-form");
    var openResetBtn = document.getElementById("open-reset-btn");
    var backToLoginBtn = document.getElementById("back-to-login-btn");

    function switchMode(mode) {
      hideEl(feedbackBox);
      var isLogin = mode === "login";
      var isRegister = mode === "register";
      var isReset = mode === "reset";
      var isRecovery = mode === "recovery";

      if (tabLogin) tabLogin.setAttribute("aria-selected", String(isLogin));
      if (tabRegister) tabRegister.setAttribute("aria-selected", String(isRegister));

      if (loginForm) loginForm.hidden = !isLogin;
      if (registerForm) registerForm.hidden = !isRegister;
      if (resetForm) resetForm.hidden = !isReset;
      if (updatePwdForm) updatePwdForm.hidden = !isRecovery;
    }

    if (tabLogin) {
      tabLogin.addEventListener("click", function () {
        switchMode("login");
      });
    }
    if (tabRegister) {
      tabRegister.addEventListener("click", function () {
        switchMode("register");
      });
    }
    if (openResetBtn) {
      openResetBtn.addEventListener("click", function () {
        switchMode("reset");
      });
    }
    if (backToLoginBtn) {
      backToLoginBtn.addEventListener("click", function () {
        switchMode("login");
      });
    }

    // 默认模式支持 ?mode=register
    if (getQueryParam("mode") === "register") {
      switchMode("register");
    } else {
      switchMode("login");
    }

    // 降级模式：显示「注册功能即将开放」提示并禁用表单
    if (isDegraded()) {
      showEl(degradedBanner);
      setFormDisabled(loginForm, true);
      setFormDisabled(registerForm, true);
      setFormDisabled(resetForm, true);
      if (tabLogin) tabLogin.disabled = true;
      if (tabRegister) tabRegister.disabled = true;
      return;
    }

    if (!client) {
      showNotice(feedbackBox, "认证组件未能加载，请刷新页面或检查网络后重试。", true);
      setFormDisabled(loginForm, true);
      setFormDisabled(registerForm, true);
      return;
    }

    // 来源提示
    var reason = getQueryParam("reason");
    if (reason === "login_required") {
      showNotice(contextNotice, "登录后查看专享内容。", false);
    } else if (reason === "join_required") {
      showNotice(contextNotice, "请先登录或注册账号，再提交开通意向登记。", false);
    }

    // 检查是否从重置密码邮件回跳
    var hash = window.location.hash || "";
    var isRecoveryHash = hash.indexOf("type=recovery") !== -1;

    client.auth.onAuthStateChange(function (event) {
      if (event === "PASSWORD_RECOVERY") {
        hideEl(signedInPanel);
        showEl(authFormsWrap);
        switchMode("recovery");
      }
    });

    if (isRecoveryHash) {
      switchMode("recovery");
    } else if (session) {
      hideEl(authFormsWrap);
      showEl(signedInPanel);
      if (signedInEmail) {
        signedInEmail.textContent = session.user.email || "";
      }
      return;
    }

    var nextAfterLogin = sanitizeNext(getQueryParam("next"), "member.html");
    var nextAfterRegister = sanitizeNext(getQueryParam("next"), "benefits.html");

    // 登录提交
    if (loginForm) {
      loginForm.addEventListener("submit", function (e) {
        e.preventDefault();
        hideEl(feedbackBox);
        var email = (document.getElementById("login-email").value || "").trim();
        var password = document.getElementById("login-password").value || "";

        if (!email || !password) {
          showNotice(feedbackBox, "请填写邮箱和密码。", true);
          return;
        }

        setFormDisabled(loginForm, true);
        client.auth
          .signInWithPassword({ email: email, password: password })
          .then(function (res) {
            if (res.error) {
              setFormDisabled(loginForm, false);
              showNotice(feedbackBox, mapAuthError(res.error), true);
              return;
            }
            window.location.href = nextAfterLogin;
          })
          .catch(function () {
            setFormDisabled(loginForm, false);
            showNotice(feedbackBox, "网络异常，请稍后重试。", true);
          });
      });
    }

    // 注册提交
    if (registerForm) {
      registerForm.addEventListener("submit", function (e) {
        e.preventDefault();
        hideEl(feedbackBox);
        var email = (document.getElementById("register-email").value || "").trim();
        var password = document.getElementById("register-password").value || "";
        var consent = document.getElementById("register-consent").checked;

        if (!email) {
          showNotice(feedbackBox, "请填写有效邮箱地址。", true);
          return;
        }
        if (password.length < 8) {
          showNotice(feedbackBox, "密码长度至少需要 8 位。", true);
          return;
        }
        if (!consent) {
          showNotice(feedbackBox, "请先阅读并勾选同意隐私说明与免责声明。", true);
          return;
        }

        setFormDisabled(registerForm, true);
        var redirectUrl = window.location.origin + window.location.pathname;
        client.auth
          .signUp({
            email: email,
            password: password,
            options: { emailRedirectTo: redirectUrl }
          })
          .then(function (res) {
            setFormDisabled(registerForm, false);
            if (res.error) {
              showNotice(feedbackBox, mapAuthError(res.error), true);
              return;
            }
            if (res.data && res.data.session) {
              window.location.href = nextAfterRegister;
              return;
            }
            registerForm.reset();
            showNotice(
              feedbackBox,
              "验证邮件已发送至你的邮箱，请查收并点击确认链接后返回登录。",
              false
            );
          })
          .catch(function () {
            setFormDisabled(registerForm, false);
            showNotice(feedbackBox, "网络异常，请稍后重试。", true);
          });
      });
    }

    // 忘记密码发送重置邮件
    if (resetForm) {
      resetForm.addEventListener("submit", function (e) {
        e.preventDefault();
        hideEl(feedbackBox);
        var email = (document.getElementById("reset-email").value || "").trim();
        if (!email) {
          showNotice(feedbackBox, "请输入注册时使用的邮箱地址。", true);
          return;
        }
        setFormDisabled(resetForm, true);
        var redirectUrl = window.location.origin + window.location.pathname;
        client.auth
          .resetPasswordForEmail(email, { redirectTo: redirectUrl })
          .then(function (res) {
            setFormDisabled(resetForm, false);
            if (res.error) {
              showNotice(feedbackBox, mapAuthError(res.error), true);
              return;
            }
            showNotice(
              feedbackBox,
              "重置密码邮件已发送，请打开邮件中的链接回到本页设置新密码。",
              false
            );
          })
          .catch(function () {
            setFormDisabled(resetForm, false);
            showNotice(feedbackBox, "网络异常，请稍后重试。", true);
          });
      });
    }

    // 设置新密码
    if (updatePwdForm) {
      updatePwdForm.addEventListener("submit", function (e) {
        e.preventDefault();
        hideEl(feedbackBox);
        var newPassword = document.getElementById("new-password").value || "";
        if (newPassword.length < 8) {
          showNotice(feedbackBox, "新密码长度至少需要 8 位。", true);
          return;
        }
        setFormDisabled(updatePwdForm, true);
        client.auth
          .updateUser({ password: newPassword })
          .then(function (res) {
            setFormDisabled(updatePwdForm, false);
            if (res.error) {
              showNotice(feedbackBox, mapAuthError(res.error), true);
              return;
            }
            showNotice(feedbackBox, "密码已更新，正在前往会员专享区。", false);
            setTimeout(function () {
              window.location.href = "member.html";
            }, 900);
          })
          .catch(function () {
            setFormDisabled(updatePwdForm, false);
            showNotice(feedbackBox, "网络异常，请稍后重试。", true);
          });
      });
    }
  }

  /* ---------- 页面逻辑：join.html ---------- */

  function initJoinPage(client, session) {
    var form = document.getElementById("join-form");
    var feedbackBox = document.getElementById("join-feedback");
    var degradedNotice = document.getElementById("join-degraded-notice");
    var successBox = document.getElementById("join-success-box");
    var fallbackBox = document.getElementById("join-fallback-box");
    var fallbackEmailEl = document.getElementById("fallback-email");
    var fallbackPreviewEl = document.getElementById("fallback-preview");
    var fallbackMailtoBtn = document.getElementById("fallback-mailto-btn");
    var fallbackCopyBtn = document.getElementById("fallback-copy-btn");
    var fallbackCopyStatus = document.getElementById("fallback-copy-status");

    var nameInput = document.getElementById("join-name");
    var emailInput = document.getElementById("join-email");
    var wechatInput = document.getElementById("join-wechat");
    var tierSelect = document.getElementById("join-tier");
    var messageInput = document.getElementById("join-message");
    var consentInput = document.getElementById("join-consent");

    // 按 URL 参数预选意向卡种
    var tierParam = getQueryParam("tier");
    if (tierSelect && (tierParam === "half_year" || tierParam === "annual")) {
      tierSelect.value = tierParam;
    }

    var degraded = isDegraded();

    if (degraded) {
      showEl(degradedNotice);
    } else {
      if (!client) {
        showNotice(feedbackBox, "服务组件未能加载，请刷新页面后重试。", true);
        setFormDisabled(form, true);
        return;
      }
      // 正式模式下需登录后提交意向，未登录先跳转 auth.html 并保留 tier 参数
      if (!session) {
        var nextPath = "join.html";
        if (tierParam === "half_year" || tierParam === "annual") {
          nextPath = "join.html?tier=" + encodeURIComponent(tierParam);
        }
        window.location.replace(
          "auth.html?next=" + encodeURIComponent(nextPath) + "&reason=join_required"
        );
        return;
      }

      // 登录后自动预填邮箱与称呼
      if (emailInput && session.user && session.user.email) {
        emailInput.value = session.user.email;
      }
      client
        .from("profiles")
        .select("display_name")
        .eq("id", session.user.id)
        .maybeSingle()
        .then(function (res) {
          if (res.data && res.data.display_name && nameInput && !nameInput.value) {
            nameInput.value = res.data.display_name;
          }
        })
        .catch(function () {});
    }

    if (!form) return;

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      hideEl(feedbackBox);
      hideEl(successBox);
      hideEl(fallbackBox);

      var name = (nameInput.value || "").trim();
      var email = (emailInput.value || "").trim();
      var wechat = (wechatInput.value || "").trim();
      var tier = tierSelect.value;
      var message = (messageInput.value || "").trim();
      var consent = consentInput.checked;

      var interests = [];
      form.querySelectorAll('input[name="interests"]:checked').forEach(function (box) {
        if (CATEGORY_LABELS[box.value]) {
          interests.push(box.value);
        }
      });

      if (!name || name.length > 30) {
        showNotice(feedbackBox, "请填写姓名或称呼（1 至 30 字）。", true);
        return;
      }
      if (!email || email.indexOf("@") === -1) {
        showNotice(feedbackBox, "请填写有效的联系邮箱。", true);
        return;
      }
      if (!wechat || wechat.length > 64) {
        showNotice(feedbackBox, "请填写微信号（1 至 64 个字符）。", true);
        return;
      }
      if (tier !== "half_year" && tier !== "annual") {
        showNotice(feedbackBox, "请选择意向卡种。", true);
        return;
      }
      if (message.length > 200) {
        showNotice(feedbackBox, "想解决的问题请控制在 200 字以内。", true);
        return;
      }
      if (!consent) {
        showNotice(feedbackBox, "请先勾选确认本页仅作意向登记且同意隐私说明与免责声明。", true);
        return;
      }

      var source = getStoredSource();

      // 降级模式：组装 mailto 链接并提供复制兜底面板
      if (degraded) {
        var contactEmail = getContactEmail();
        var interestText = interests.length
          ? interests
              .map(function (k) {
                return CATEGORY_LABELS[k];
              })
              .join("、")
          : "未指定";

        var lines = [
          "【KZG 会员站开通意向登记】",
          "姓名/称呼：" + name,
          "联系邮箱：" + email,
          "微信号：" + wechat,
          "意向卡种：" + TIER_LABELS[tier],
          "关注方向：" + interestText,
          "想解决的问题：" + (message || "无")
        ];
        if (source) {
          lines.push("访问来源：" + source);
        }
        lines.push("声明确认：已知悉本次提交仅为意向登记，不涉及收款与购买义务。");

        var bodyText = lines.join("\n");
        var subject = "KZG 会员开通意向登记 - " + TIER_LABELS[tier] + " - " + name;
        var mailtoUrl =
          "mailto:" +
          encodeURIComponent(contactEmail) +
          "?subject=" +
          encodeURIComponent(subject) +
          "&body=" +
          encodeURIComponent(bodyText);

        if (fallbackEmailEl) fallbackEmailEl.textContent = contactEmail;
        if (fallbackPreviewEl) fallbackPreviewEl.textContent = bodyText;
        if (fallbackMailtoBtn) fallbackMailtoBtn.setAttribute("href", mailtoUrl);
        if (fallbackCopyStatus) fallbackCopyStatus.textContent = "";

        showEl(fallbackBox);
        fallbackBox.scrollIntoView({ behavior: "smooth", block: "nearest" });

        if (fallbackCopyBtn) {
          fallbackCopyBtn.onclick = function () {
            var copyPayload = "收件邮箱：" + contactEmail + "\n主题：" + subject + "\n\n" + bodyText;
            copyTextToClipboard(copyPayload)
              .then(function () {
                if (fallbackCopyStatus) {
                  fallbackCopyStatus.textContent =
                    "已复制登记内容，请粘贴至邮件发送给 " + contactEmail + "。";
                }
              })
              .catch(function () {
                if (fallbackCopyStatus) {
                  fallbackCopyStatus.textContent = "自动复制受限，请手动选中上方文本复制。";
                }
              });
          };
        }

        // 尝试唤起系统默认邮件客户端（若在内置浏览器中被拦截，用户仍可使用下方按钮与复制功能）
        try {
          var launcher = document.createElement("a");
          launcher.href = mailtoUrl;
          launcher.style.display = "none";
          document.body.appendChild(launcher);
          launcher.click();
          document.body.removeChild(launcher);
        } catch (_) {}

        return;
      }

      // 正式模式：写入 Supabase leads 表
      setFormDisabled(form, true);
      var payload = {
        user_id: session.user.id,
        name: name,
        email: email,
        wechat: wechat,
        tier: tier,
        interests: interests,
        message: message || null,
        source: source || null,
        consent_at: new Date().toISOString(),
        status: "new"
      };

      client
        .from("leads")
        .insert(payload)
        .then(function (res) {
          setFormDisabled(form, false);
          if (res.error) {
            if (res.error.code === "23505") {
              showNotice(
                feedbackBox,
                "你已登记过该卡种意向，无需重复提交，可直接前往会员专享区。",
                false
              );
              showEl(successBox);
              var titleEl = successBox.querySelector(".notice-title");
              if (titleEl) titleEl.textContent = "你已登记该卡种意向";
              return;
            }
            showNotice(feedbackBox, "提交失败，请检查网络或稍后重试。", true);
            return;
          }

          // 同步更新用户称呼（非阻塞）
          client
            .from("profiles")
            .update({ display_name: name })
            .eq("id", session.user.id)
            .then(function () {})
            .catch(function () {});

          hideEl(form);
          showEl(successBox);
          var successTitle = successBox.querySelector(".notice-title");
          if (successTitle) successTitle.textContent = "登记成功，专享区已为你打开";
        })
        .catch(function () {
          setFormDisabled(form, false);
          showNotice(feedbackBox, "网络异常，请稍后重试。", true);
        });
    });
  }

  /* ---------- 页面逻辑：member.html ---------- */

  function createPostCardElement(post) {
    var article = document.createElement("article");
    article.className = "post-card";

    var meta = document.createElement("div");
    meta.className = "post-meta";

    var catSpan = document.createElement("span");
    catSpan.textContent = CATEGORY_LABELS[post.category] || "专题内容";
    meta.appendChild(catSpan);

    var dateSpan = document.createElement("span");
    dateSpan.textContent = formatDate(post.published_at);
    meta.appendChild(dateSpan);

    var h3 = document.createElement("h3");
    h3.className = "card-title";
    h3.textContent = post.title || "未命名内容";

    var summary = document.createElement("p");
    summary.className = "card-desc";
    summary.textContent = post.summary || "";

    var toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "btn btn--secondary";
    toggleBtn.style.marginTop = "16px";
    toggleBtn.textContent = "展开阅读正文";
    toggleBtn.setAttribute("aria-expanded", "false");

    var bodyWrap = document.createElement("div");
    bodyWrap.className = "post-body";
    bodyWrap.hidden = true;

    var bodyText = document.createElement("div");
    // 纯文本渲染，避免脚本注入
    bodyText.textContent = post.body || "";
    bodyWrap.appendChild(bodyText);

    var postDisclaimer = document.createElement("p");
    postDisclaimer.className = "disclaimer-inline";
    postDisclaimer.textContent = SHORT_DISCLAIMER;
    bodyWrap.appendChild(postDisclaimer);

    toggleBtn.addEventListener("click", function () {
      var expanded = bodyWrap.hidden;
      bodyWrap.hidden = !expanded;
      toggleBtn.setAttribute("aria-expanded", String(expanded));
      toggleBtn.textContent = expanded ? "收起正文" : "展开阅读正文";
    });

    article.appendChild(meta);
    article.appendChild(h3);
    article.appendChild(summary);
    article.appendChild(toggleBtn);
    article.appendChild(bodyWrap);

    return article;
  }

  function initMemberPage(client, session) {
    var loadingBox = document.getElementById("member-loading");
    var degradedBox = document.getElementById("member-degraded");
    var appBox = document.getElementById("member-app");
    var displayNameEl = document.getElementById("member-display-name");
    var badgeEl = document.getElementById("member-identity-badge");
    var unregisteredNotice = document.getElementById("member-unregistered-notice");
    var lockedWall = document.getElementById("member-locked-wall");
    var unlockedWall = document.getElementById("member-unlocked-wall");
    var postsContainer = document.getElementById("member-posts-list");
    var emptyState = document.getElementById("member-empty-state");
    var guidePostSlot = document.getElementById("member-guide-slot");
    var leadsSection = document.getElementById("member-leads-section");
    var leadsList = document.getElementById("member-leads-list");

    // 1. 降级模式：显示「专享区即将开放」并引导至登记页
    if (isDegraded()) {
      hideEl(loadingBox);
      showEl(degradedBox);
      return;
    }

    if (!client) {
      if (loadingBox) {
        loadingBox.textContent = "服务组件加载失败，请刷新页面后重试。";
      }
      return;
    }

    // 2. 未登录：立即跳转 auth.html
    if (!session) {
      window.location.replace("auth.html?next=member.html&reason=login_required");
      return;
    }

    // 3. 已登录：并行查询用户资料、登记记录和可见文章
    Promise.all([
      client.from("profiles").select("display_name").eq("id", session.user.id).maybeSingle(),
      client
        .from("leads")
        .select("id, name, tier, status, created_at")
        .eq("user_id", session.user.id)
        .order("created_at", { ascending: false }),
      client
        .from("posts")
        .select("id, title, summary, body, category, access_level, published_at")
        .eq("is_published", true)
        .order("published_at", { ascending: false })
    ])
      .then(function (results) {
        var profileRes = results[0];
        var leadsRes = results[1];
        var postsRes = results[2];

        var profile = profileRes && profileRes.data ? profileRes.data : null;
        var leads = leadsRes && Array.isArray(leadsRes.data) ? leadsRes.data : [];
        var posts = postsRes && Array.isArray(postsRes.data) ? postsRes.data : [];

        var hasAnnual = leads.some(function (item) {
          return item.tier === "annual";
        });
        var hasLead = leads.length > 0;

        var shownName =
          (profile && profile.display_name) ||
          (leads[0] && leads[0].name) ||
          (session.user && session.user.email) ||
          "会员";

        if (displayNameEl) displayNameEl.textContent = shownName;

        if (badgeEl) {
          if (!hasLead) {
            badgeEl.textContent = "免费注册会员（已注册未登记）";
          } else if (hasAnnual) {
            badgeEl.textContent = "年卡意向会员";
          } else {
            badgeEl.textContent = "半年卡意向会员";
          }
        }

        // 新手导读（优先展示数据库中 access_level = registered 的已发布导读）
        var registeredPosts = posts.filter(function (p) {
          return p.access_level === "registered";
        });
        var leadPosts = posts.filter(function (p) {
          return p.access_level === "lead";
        });

        if (guidePostSlot && registeredPosts.length > 0) {
          guidePostSlot.textContent = "";
          registeredPosts.forEach(function (post) {
            guidePostSlot.appendChild(createPostCardElement(post));
          });
        }

        if (!hasLead) {
          // 已登录、未登记：显示「已注册未登记」引导去 join.html，内容墙置灰占位
          showEl(unregisteredNotice);
          showEl(lockedWall);
          hideEl(unlockedWall);
          hideEl(leadsSection);
        } else {
          // 已登录、已登记：展示我的登记与已发布专享内容
          hideEl(unregisteredNotice);
          hideEl(lockedWall);
          showEl(unlockedWall);
          showEl(leadsSection);

          if (leadsList) {
            leadsList.textContent = "";
            leads.forEach(function (item) {
              var row = document.createElement("div");
              row.className = "lead-row";

              var tierEl = document.createElement("strong");
              tierEl.textContent = TIER_LABELS[item.tier] || item.tier;

              var timeEl = document.createElement("span");
              timeEl.textContent = "提交时间：" + formatDate(item.created_at);

              var statusEl = document.createElement("span");
              statusEl.textContent = "状态：" + (STATUS_LABELS[item.status] || item.status);

              row.appendChild(tierEl);
              row.appendChild(timeEl);
              row.appendChild(statusEl);
              leadsList.appendChild(row);
            });
          }

          if (postsContainer) {
            postsContainer.textContent = "";
            if (leadPosts.length === 0) {
              showEl(emptyState);
            } else {
              hideEl(emptyState);
              leadPosts.forEach(function (post) {
                postsContainer.appendChild(createPostCardElement(post));
              });
            }
          }
        }

        hideEl(loadingBox);
        showEl(appBox);
      })
      .catch(function () {
        if (loadingBox) {
          loadingBox.textContent = "加载专享区数据时遇到网络异常，请刷新重试。";
        }
      });
  }

  /* ---------- 启动入口 ---------- */

  function bootstrap() {
    captureSourceAttribution();
    var page = document.body ? document.body.dataset.page : "";

    if (isDegraded()) {
      updateNavigation(null);
      bindLogoutButtons(null);
      if (page === "auth") initAuthPage(null, null);
      if (page === "join") initJoinPage(null, null);
      if (page === "member") initMemberPage(null, null);
      return;
    }

    var client = initSupabase();
    bindLogoutButtons(client);

    if (!client) {
      updateNavigation(null);
      if (page === "auth") initAuthPage(null, null);
      if (page === "join") initJoinPage(null, null);
      if (page === "member") initMemberPage(null, null);
      return;
    }

    client.auth.onAuthStateChange(function (_event, session) {
      updateNavigation(session);
    });

    client.auth
      .getSession()
      .then(function (res) {
        var session = res && res.data ? res.data.session : null;
        updateNavigation(session);
        if (page === "auth") initAuthPage(client, session);
        if (page === "join") initJoinPage(client, session);
        if (page === "member") initMemberPage(client, session);
      })
      .catch(function () {
        updateNavigation(null);
        if (page === "auth") initAuthPage(client, null);
        if (page === "join") initJoinPage(client, null);
        if (page === "member") initMemberPage(client, null);
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
