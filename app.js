/* ===== سوقنا — واجهة ثابتة + Supabase ===== */
(function () {
  const CAT_CLASS = {
    "إلكترونيات": "cat-electronics",
    "منزل ومطبخ": "cat-home",
    "حرف يدوية": "cat-craft",
    "أزياء": "cat-fashion",
    "كتب": "cat-books",
    "أخرى": "cat-other",
  };

  const CATEGORIES = [
    "إلكترونيات",
    "منزل ومطبخ",
    "حرف يدوية",
    "أزياء",
    "كتب",
    "أخرى",
  ];

  const STATUS_LABELS = {
    pending: "قيد الانتظار",
    confirmed: "مؤكد",
    completed: "مكتمل",
    cancelled: "ملغى",
  };

  const AUTH_DOMAIN = "souqna.app";
  const TABLE = {
    products: "products_feed",
    reviews: "reviews_feed",
    orders: "orders_feed",
    messages: "messages_feed",
    profiles: "profiles",
    profileStats: "profile_stats",
  };

  const cfg = window.SOUQ_CONFIG || {};
  const configured =
    typeof cfg.supabaseUrl === "string" &&
    /^https:\/\/.+\.supabase\.co\/?$/.test(cfg.supabaseUrl) &&
    typeof cfg.supabaseAnonKey === "string" &&
    cfg.supabaseAnonKey.length > 40;

  const sb =
    configured && window.supabase
      ? window.supabase.createClient(cfg.supabaseUrl.replace(/\/$/, ""), cfg.supabaseAnonKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
        })
      : null;

  let meCache;

  function httpError(message, status) {
    const err = new Error(message);
    err.status = status || 400;
    return err;
  }

  function mapError(error, fallback) {
    const msg = String((error && (error.message || error.error_description || error.hint)) || "");
    if (msg) console.error("[souqna]", msg, error);
    if (/duplicate key|already registered|already exists|profiles_username/i.test(msg)) {
      return httpError("اسم المستخدم محجوز، جرّب اسماً آخر", 409);
    }
    if (/invalid login credentials/i.test(msg)) {
      return httpError("اسم المستخدم أو كلمة السر غير صحيحة", 401);
    }
    if (/email not confirmed/i.test(msg)) {
      return httpError(
        "الحساب أُنشئ لكن تأكيد البريد ما زال مفعّلاً. عطّل خيار Confirm email من إعدادات Supabase ثم سجّل الدخول.",
        400
      );
    }
    if (/change_not_allowed/i.test(msg)) {
      return httpError("لا يمكن تغيير حالة الطلب بهذه الطريقة", 400);
    }
    if (/row-level security|permission denied/i.test(msg)) {
      return httpError("ما عندك صلاحية لهذا الإجراء", 403);
    }
    if (/payload too large|exceeded the maximum/i.test(msg)) {
      return httpError("حجم الصورة كبير جداً (الحد 4MB)", 400);
    }
    return httpError(fallback || "حدث خطأ غير متوقع، جرّب مرة أخرى", 500);
  }

  function ensureClient() {
    if (!sb) {
      throw httpError(
        "الموقع غير مهيّأ بعد: لازم تضيف رابط مشروع Supabase والمفتاح العام في ملف config.js.",
        503
      );
    }
    return sb;
  }

  /* ---------- تحويل صفوف قاعدة البيانات ---------- */
  function pUser(row) {
    if (!row) return null;
    return {
      id: row.id,
      username: row.username || "",
      name: row.name || "عضو",
      verified: Boolean(row.verified),
      isAdmin: Boolean(row.is_admin),
      bio: row.bio || "",
      createdAt: Number(row.created_at) || 0,
    };
  }

  function profileFrom(row, prefix) {
    if (!row || !row[prefix + "_id"]) return null;
    return {
      id: row[prefix + "_id"],
      username: row[prefix + "_username"] || "",
      name: row[prefix + "_name"] || "عضو",
      verified: Boolean(row[prefix + "_verified"]),
      isAdmin: Boolean(row[prefix + "_is_admin"]),
      bio: row[prefix + "_bio"] || "",
      createdAt: Number(row[prefix + "_created_at"]) || 0,
    };
  }

  function productOf(row) {
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      price: Number(row.price) || 0,
      category: row.category,
      description: row.description || "",
      emoji: row.emoji || "📦",
      image: row.image || null,
      sellerId: row.seller_id,
      createdAt: Number(row.created_at) || 0,
      seller: profileFrom(row, "seller"),
      rating: {
        avg: Number(row.rating_avg) || 0,
        count: Number(row.rating_count) || 0,
      },
    };
  }

  function reviewOf(row) {
    if (!row) return null;
    return {
      id: row.id,
      rating: Number(row.rating) || 0,
      comment: row.comment || "",
      createdAt: Number(row.created_at) || 0,
      updatedAt: Number(row.updated_at || row.created_at) || 0,
      user: profileFrom(row, "user"),
      product: { id: row.product_id, title: row.product_title || "منتج محذوف" },
    };
  }

  function orderOf(row) {
    if (!row) return null;
    const live = Boolean(row.cur_product_title);
    return {
      id: row.id,
      quantity: Number(row.quantity) || 1,
      unitPrice: Number(row.unit_price) || 0,
      total: Number(row.total) || 0,
      status: row.status,
      statusLabel: STATUS_LABELS[row.status] || row.status,
      address: row.address || "",
      phone: row.phone || "",
      note: row.note || "",
      createdAt: Number(row.created_at) || 0,
      updatedAt: Number(row.updated_at || row.created_at) || 0,
      product: live
        ? {
            id: row.product_id,
            title: row.cur_product_title,
            emoji: row.cur_product_emoji || row.product_emoji || "📦",
            image: row.cur_product_image || row.product_image || null,
          }
        : {
            id: null,
            title: row.product_title || "منتج محذوف",
            emoji: row.product_emoji || "📦",
            image: row.product_image || null,
          },
      buyer: profileFrom(row, "buyer"),
      seller: profileFrom(row, "seller"),
    };
  }

  function messageOf(row, meId) {
    return {
      id: Number(row.id),
      body: row.body,
      createdAt: Number(row.created_at) || 0,
      from: profileFrom(row, "from"),
      to: profileFrom(row, "to"),
      mine: row.from_id === meId,
      read: Boolean(row.read),
      product: row.product_id
        ? { id: row.product_id, title: row.product_title || "منتج محذوف" }
        : null,
    };
  }

  /* ---------- الحساب ---------- */
  async function fetchMe() {
    if (!sb) return null;
    try {
      const { data } = await sb.auth.getSession();
      const session = data && data.session;
      if (!session) return null;
      const { data: row, error } = await sb
        .from(TABLE.profiles)
        .select("*")
        .eq("id", session.user.id)
        .maybeSingle();
      if (error) throw error;
      if (!row) {
        await sb.auth.signOut();
        return null;
      }
      return pUser(row);
    } catch (err) {
      console.error("[souqna] getMe", err);
      return null;
    }
  }

  async function getMe(force) {
    if (meCache !== undefined && !force) return meCache;
    meCache = await fetchMe();
    return meCache;
  }

  function requireUser(next) {
    return getMe().then((user) => {
      if (!user) {
        const target = next || location.pathname + location.search;
        location.href = "auth.html?next=" + encodeURIComponent(target);
        return null;
      }
      return user;
    });
  }

  async function logout() {
    try {
      if (sb) await sb.auth.signOut();
    } catch {}
    meCache = null;
    location.href = "index.html";
  }

  /* ---------- الصور ---------- */
  const MAX_IMAGE = 4 * 1024 * 1024;
  const IMAGE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

  async function uploadImage(dataUrl, userId) {
    ensureClient();
    const match = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      String(dataUrl || "")
    );
    if (!match) throw httpError("صيغة الصورة غير مدعومة (JPG أو PNG أو WebP)", 400);
    const ext = match[1].toLowerCase() === "png" ? "png" : match[1].toLowerCase() === "webp" ? "webp" : "jpg";
    const binary = atob(match[2].replace(/\s/g, ""));
    if (!binary.length) throw httpError("ملف الصورة فارغ", 400);
    if (binary.length > MAX_IMAGE) throw httpError("حجم الصورة كبير جداً (الحد 4MB)", 400);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: IMAGE_TYPES[ext] });
    const name =
      (typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID().replace(/-/g, "")
        : Math.random().toString(16).slice(2) + Date.now().toString(16)) + "." + ext;
    const objectPath = userId + "/" + name;
    const { error } = await sb.storage.from("products").upload(objectPath, blob, {
      contentType: IMAGE_TYPES[ext],
      cacheControl: "31536000",
      upsert: false,
    });
    if (error) throw mapError(error, "تعذّر رفع الصورة");
    return sb.storage.from("products").getPublicUrl(objectPath).data.publicUrl;
  }

  async function deleteImage(imageUrl) {
    if (!sb || typeof imageUrl !== "string") return;
    const marker = "/storage/v1/object/public/products/";
    const idx = imageUrl.indexOf(marker);
    if (idx === -1) return;
    const objectPath = decodeURIComponent(imageUrl.slice(idx + marker.length).split("?")[0]);
    try {
      await sb.storage.from("products").remove([objectPath]);
    } catch {}
  }

  /* ---------- موجّه API المحلي (نفس مسارات النسخة القديمة) ---------- */
  async function api(path, options = {}) {
    ensureClient();
    const url = new URL(path, "https://souqna.local");
    const method = options.method || (options.body ? "POST" : "GET");
    try {
      return await route(url.pathname, url.searchParams, method, options.body || {});
    } catch (err) {
      if (err && err.status) throw err;
      throw mapError(err);
    }
  }

  async function route(pathname, params, method, body) {
    const me = await getMe();

    /* ---- الحساب ---- */
    if (pathname === "/api/me" && method === "GET") {
      return { user: me };
    }

    if (pathname === "/api/auth/signup" && method === "POST") {
      const username = String(body.username || "").trim().slice(0, 20);
      const name = String(body.name || "").trim().slice(0, 40);
      const password = String(body.password || "");
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
        throw httpError("اسم المستخدم يجب أن يكون 3–20 حرفاً بالإنجليزية أو الأرقام أو _", 400);
      }
      if (name.length < 2) throw httpError("الاسم الظاهر قصير جداً", 400);
      if (password.length < 6) throw httpError("كلمة السر يجب أن تكون 6 أحرف على الأقل", 400);

      const lower = username.toLowerCase();
      const { count, error: countError } = await sb
        .from(TABLE.profiles)
        .select("id", { count: "exact", head: true })
        .eq("username_lower", lower);
      if (countError) throw mapError(countError, "تعذّر التحقق من اسم المستخدم");
      if ((count || 0) > 0) throw httpError("اسم المستخدم محجوز، جرّب اسماً آخر", 409);

      const email = lower + "@" + AUTH_DOMAIN;
      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: { data: { username, name } },
      });
      if (error) throw mapError(error, "تعذّر إنشاء الحساب");
      if (!data || !data.user) throw httpError("تعذّر إنشاء الحساب، جرّب مرة أخرى", 400);
      if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        throw httpError("اسم المستخدم محجوز، جرّب اسماً آخر", 409);
      }

      if (!data.session) {
        const signed = await sb.auth.signInWithPassword({ email, password });
        if (signed.error) throw mapError(signed.error, "تعذّر تسجيل الدخول بعد إنشاء الحساب");
      }

      const { data: row, error: profileError } = await sb
        .from(TABLE.profiles)
        .select("*")
        .eq("id", data.user.id)
        .maybeSingle();
      if (profileError) throw mapError(profileError, "تعذّر تحميل الحساب");
      if (!row) throw httpError("تعذّر إنشاء الملف الشخصي، جرّب اسماً آخر", 400);
      meCache = pUser(row);
      return { user: meCache };
    }

    if (pathname === "/api/auth/login" && method === "POST") {
      const username = String(body.username || "").trim().slice(0, 20);
      const password = String(body.password || "");
      if (!username || !password) throw httpError("أدخل اسم المستخدم وكلمة السر", 400);
      const { error } = await sb.auth.signInWithPassword({
        email: username.toLowerCase() + "@" + AUTH_DOMAIN,
        password,
      });
      if (error) throw mapError(error, "اسم المستخدم أو كلمة السر غير صحيحة");
      meCache = await fetchMe();
      if (!meCache) throw httpError("اسم المستخدم أو كلمة السر غير صحيحة", 401);
      return { user: meCache };
    }

    if (pathname === "/api/auth/logout" && method === "POST") {
      if (sb) await sb.auth.signOut();
      meCache = null;
      return { ok: true };
    }

    /* ---- التصنيفات والحالة ---- */
    if (pathname === "/api/categories" && method === "GET") {
      return { categories: CATEGORIES };
    }

    if (pathname === "/api/status" && method === "GET") {
      const [profiles, products] = await Promise.all([
        sb.from(TABLE.profiles).select("id", { count: "exact", head: true }),
        sb.from("products").select("id", { count: "exact", head: true }),
      ]);
      const users = profiles.count || 0;
      return { firstUser: users === 0, users, products: products.count || 0 };
    }

    if (pathname === "/api/health" && method === "GET") {
      return { ok: true, time: Date.now() };
    }

    /* ---- المنتجات ---- */
    if (pathname === "/api/products" && method === "GET") {
      const q = String(params.get("q") || "").trim().toLowerCase().slice(0, 80);
      const category = String(params.get("category") || "").trim().slice(0, 40);
      const seller = String(params.get("seller") || "").trim().slice(0, 40);

      const { data, error } = await sb
        .from(TABLE.products)
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw mapError(error, "تعذّر تحميل المنتجات");

      const all = (data || []).map(productOf);
      let list = all;
      if (category && category !== "الكل") list = list.filter((p) => p.category === category);
      if (seller) list = list.filter((p) => p.sellerId === seller);
      if (q) {
        list = list.filter((p) =>
          (p.title + " " + p.description + " " + p.category).toLowerCase().includes(q)
        );
      }
      return { products: list, categories: CATEGORIES, total: all.length };
    }

    const productReviews = pathname.match(/^\/api\/products\/([\w-]+)\/reviews$/);
    if (productReviews) {
      const productId = productReviews[1];
      const { data: product, error: productError } = await sb
        .from("products")
        .select("id, seller_id")
        .eq("id", productId)
        .maybeSingle();
      if (productError) throw mapError(productError);
      if (!product) throw httpError("المنتج غير موجود", 404);

      if (method === "GET") {
        const { data, error } = await sb
          .from(TABLE.reviews)
          .select("*")
          .eq("product_id", productId)
          .order("created_at", { ascending: false });
        if (error) throw mapError(error, "تعذّر تحميل التقييمات");
        const reviews = (data || []).map(reviewOf);
        const count = reviews.length;
        const sum = reviews.reduce((total, review) => total + review.rating, 0);
        const mine = me ? reviews.find((review) => review.user && review.user.id === me.id) : null;
        return {
          reviews,
          rating: { avg: count ? Math.round((sum / count) * 10) / 10 : 0, count },
          myReviewId: mine ? mine.id : null,
          canReview: Boolean(me && me.id !== product.seller_id),
        };
      }

      if (method === "POST") {
        if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
        if (product.seller_id === me.id) throw httpError("لا يمكنك تقييم منتجك الخاص", 400);
        const rating = Number(body.rating);
        const comment = String(body.comment || "").trim().slice(0, 500);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
          throw httpError("اختر تقييماً من 1 إلى 5 نجوم", 400);
        }

        const { data: existing, error: existingError } = await sb
          .from("reviews")
          .select("id")
          .eq("product_id", productId)
          .eq("user_id", me.id)
          .maybeSingle();
        if (existingError) throw mapError(existingError);

        let reviewId;
        if (existing) {
          const { data: updated, error } = await sb
            .from("reviews")
            .update({
              rating,
              comment,
              updated_at: Date.now(),
            })
            .eq("id", existing.id)
            .select("id")
            .single();
          if (error) throw mapError(error, "تعذّر تحديث التقييم");
          reviewId = updated.id;
        } else {
          const { data: inserted, error } = await sb
            .from("reviews")
            .insert({ product_id: productId, user_id: me.id, rating, comment })
            .select("id")
            .single();
          if (error) throw mapError(error, "تعذّر إرسال التقييم");
          reviewId = inserted.id;
        }

        const { data: row, error: fetchError } = await sb
          .from(TABLE.reviews)
          .select("*")
          .eq("id", reviewId)
          .single();
        if (fetchError) throw mapError(fetchError);
        return { review: reviewOf(row) };
      }
    }

    const productMatch = pathname.match(/^\/api\/products\/([\w-]+)$/);
    if (productMatch) {
      const productId = productMatch[1];

      if (method === "GET") {
        const { data, error } = await sb
          .from(TABLE.products)
          .select("*")
          .eq("id", productId)
          .maybeSingle();
        if (error) throw mapError(error);
        if (!data) throw httpError("المنتج غير موجود", 404);
        return { product: productOf(data) };
      }

      if (method === "DELETE") {
        if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
        const { data: row, error } = await sb
          .from("products")
          .select("id, seller_id, image")
          .eq("id", productId)
          .maybeSingle();
        if (error) throw mapError(error);
        if (!row) throw httpError("المنتج غير موجود", 404);
        if (row.seller_id !== me.id && !me.isAdmin) {
          throw httpError("لا يمكنك حذف هذا المنتج", 403);
        }
        const { error: deleteError } = await sb.from("products").delete().eq("id", productId);
        if (deleteError) throw mapError(deleteError, "تعذّر حذف المنتج");
        await deleteImage(row.image);
        return { ok: true };
      }
    }

    if (pathname === "/api/products" && method === "POST") {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      const title = String(body.title || "").trim().slice(0, 80);
      const category = String(body.category || "").trim().slice(0, 40);
      const description = String(body.description || "").trim().slice(0, 1500);
      const emoji = String(body.emoji || "").trim().slice(0, 8) || "📦";
      const price = Number(body.price);

      if (title.length < 3) throw httpError("عنوان المنتج قصير جداً", 400);
      if (!CATEGORIES.includes(category)) throw httpError("اختر تصنيفاً صحيحاً", 400);
      if (!Number.isFinite(price) || price <= 0) throw httpError("السعر غير صحيح", 400);

      let image = null;
      if (body.image) image = await uploadImage(body.image, me.id);

      const { data: inserted, error } = await sb
        .from("products")
        .insert({
          title,
          price: Math.round(price),
          category,
          description,
          emoji,
          image,
          seller_id: me.id,
        })
        .select("id")
        .single();
      if (error) throw mapError(error, "تعذّر نشر المنتج");

      const { data: row, error: fetchError } = await sb
        .from(TABLE.products)
        .select("*")
        .eq("id", inserted.id)
        .single();
      if (fetchError) throw mapError(fetchError);
      return { product: productOf(row) };
    }

    const reviewDelete = pathname.match(/^\/api\/reviews\/([\w-]+)$/);
    if (reviewDelete && method === "DELETE") {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      const reviewId = reviewDelete[1];
      const { data: row, error } = await sb
        .from("reviews")
        .select("id, user_id")
        .eq("id", reviewId)
        .maybeSingle();
      if (error) throw mapError(error);
      if (!row) throw httpError("التقييم غير موجود", 404);
      if (row.user_id !== me.id && !me.isAdmin) {
        throw httpError("لا يمكنك حذف هذا التقييم", 403);
      }
      const { error: deleteError } = await sb.from("reviews").delete().eq("id", reviewId);
      if (deleteError) throw mapError(deleteError, "تعذّر حذف التقييم");
      return { ok: true };
    }

    /* ---- الطلبات ---- */
    if (pathname === "/api/orders" && method === "POST") {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      const productId = String(body.productId || "").trim().slice(0, 60);
      const { data: product, error: productError } = await sb
        .from("products")
        .select("id, title, emoji, image, price, seller_id")
        .eq("id", productId)
        .maybeSingle();
      if (productError) throw mapError(productError);
      if (!product) throw httpError("المنتج غير موجود", 404);
      if (product.seller_id === me.id) throw httpError("لا يمكنك طلب منتجك الخاص", 400);

      const quantity = Number(body.quantity);
      const address = String(body.address || "").trim().slice(0, 300);
      const phone = String(body.phone || "").trim().slice(0, 30);
      const note = String(body.note || "").trim().slice(0, 500);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
        throw httpError("الكمية يجب أن تكون بين 1 و 99", 400);
      }
      if (address.length < 5) throw httpError("اكتب عنوان التوصيل بشكل أوضح", 400);
      if (phone.length < 5) throw httpError("أدخل رقم هاتف صحيحاً", 400);

      const { data: inserted, error } = await sb
        .from("orders")
        .insert({
          product_id: product.id,
          product_title: product.title,
          product_emoji: product.emoji,
          product_image: product.image,
          unit_price: product.price,
          quantity,
          total: product.price * quantity,
          buyer_id: me.id,
          seller_id: product.seller_id,
          address,
          phone,
          note,
        })
        .select("id")
        .single();
      if (error) throw mapError(error, "تعذّر إرسال الطلب");

      const { data: row, error: fetchError } = await sb
        .from(TABLE.orders)
        .select("*")
        .eq("id", inserted.id)
        .single();
      if (fetchError) throw mapError(fetchError);
      return { order: orderOf(row) };
    }

    if (pathname === "/api/orders" && method === "GET") {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      const role = String(params.get("role") || "buyer").trim() || "buyer";
      let query = sb.from(TABLE.orders).select("*").order("created_at", { ascending: false });
      if (role === "all" && me.isAdmin) {
        // كل الطلبات
      } else if (role === "seller") {
        query = query.eq("seller_id", me.id);
      } else {
        query = query.eq("buyer_id", me.id);
      }
      const { data, error } = await query;
      if (error) throw mapError(error, "تعذّر تحميل الطلبات");
      return { orders: (data || []).map(orderOf) };
    }

    const orderMatch = pathname.match(/^\/api\/orders\/([\w-]+)$/);
    if (orderMatch && method === "PATCH") {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      const status = String(body.status || "").trim();
      if (!STATUS_LABELS[status]) throw httpError("حالة الطلب غير صحيحة", 400);
      const { data, error } = await sb
        .from("orders")
        .update({ status, updated_at: Date.now() })
        .eq("id", orderMatch[1])
        .select("id");
      if (error) throw mapError(error, "تعذّر تحديث الطلب");
      if (!data || !data.length) throw httpError("لا يمكن تغيير حالة الطلب بهذه الطريقة", 400);

      const { data: row, error: fetchError } = await sb
        .from(TABLE.orders)
        .select("*")
        .eq("id", orderMatch[1])
        .single();
      if (fetchError) throw mapError(fetchError);
      return { order: orderOf(row) };
    }

    /* ---- الأعضاء ---- */
    if (pathname === "/api/users" && method === "GET") {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      const q = String(params.get("q") || "").trim().toLowerCase().slice(0, 60);
      const { data, error } = await sb
        .from(TABLE.profileStats)
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw mapError(error, "تعذّر تحميل الأعضاء");
      const users = (data || [])
        .filter((row) => row.id !== me.id)
        .filter((row) =>
          q ? (row.name + " " + row.username).toLowerCase().includes(q) : true
        )
        .slice(0, 30)
        .map((row) => ({ ...pUser(row), productCount: Number(row.product_count) || 0 }));
      return { users };
    }

    const userMatch = pathname.match(/^\/api\/users\/([\w-]+)$/);
    if (userMatch && method === "GET") {
      const { data, error } = await sb
        .from(TABLE.profileStats)
        .select("*")
        .eq("id", userMatch[1])
        .maybeSingle();
      if (error) throw mapError(error);
      if (!data) throw httpError("العضو غير موجود", 404);
      return {
        user: { ...pUser(data), productCount: Number(data.product_count) || 0 },
      };
    }

    /* ---- المحادثات ---- */
    if (pathname === "/api/conversations" && method === "GET") {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      const { data, error } = await sb
        .from(TABLE.messages)
        .select("*")
        .or("from_id.eq." + me.id + ",to_id.eq." + me.id)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw mapError(error, "تعذّر تحميل المحادثات");

      const peers = new Map();
      for (const row of data || []) {
        const peerId = row.from_id === me.id ? row.to_id : row.from_id;
        let entry = peers.get(peerId);
        if (!entry) {
          entry = {
            peerId,
            peer: row.from_id === peerId ? profileFrom(row, "from") : profileFrom(row, "to"),
            last: row,
            unread: 0,
          };
          peers.set(peerId, entry);
        }
        if (row.to_id === me.id && !row.read) entry.unread += 1;
      }

      const conversations = [...peers.values()]
        .map((entry) => ({
          peer: entry.peer || { id: entry.peerId, name: "عضو محذوف", username: "" },
          lastMessage: {
            id: Number(entry.last.id),
            body: entry.last.body,
            createdAt: Number(entry.last.created_at) || 0,
            mine: entry.last.from_id === me.id,
          },
          unread: entry.unread,
        }))
        .sort((a, b) => b.lastMessage.createdAt - a.lastMessage.createdAt);

      const totalUnread = conversations.reduce((sum, c) => sum + c.unread, 0);
      return { conversations, totalUnread };
    }

    const threadMatch = pathname.match(/^\/api\/conversations\/([\w-]+)\/messages$/);
    if (threadMatch) {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      const peerId = threadMatch[1];
      if (peerId === me.id) throw httpError("لا يمكنك مراسلة نفسك", 400);

      const { data: peerRow, error: peerError } = await sb
        .from(TABLE.profileStats)
        .select("*")
        .eq("id", peerId)
        .maybeSingle();
      if (peerError) throw mapError(peerError);
      if (!peerRow) throw httpError("العضو غير موجود", 404);
      const peer = pUser(peerRow);

      if (method === "GET") {
        const pair =
          "and(from_id.eq." +
          me.id +
          ",to_id.eq." +
          peerId +
          "),and(from_id.eq." +
          peerId +
          ",to_id.eq." +
          me.id +
          ")";
        const { data, error } = await sb
          .from(TABLE.messages)
          .select("*")
          .or(pair)
          .order("created_at", { ascending: true })
          .limit(1000);
        if (error) throw mapError(error, "تعذّر تحميل الرسائل");

        const messages = data || [];

        if (messages.some((row) => row.to_id === me.id && !row.read)) {
          const { error: readError } = await sb
            .from("messages")
            .update({ read: true })
            .eq("to_id", me.id)
            .eq("from_id", peerId)
            .eq("read", false);
          if (readError) console.error("[souqna] mark read", readError);
        }

        return { peer, messages: messages.map((row) => messageOf(row, me.id)) };
      }

      if (method === "POST") {
        const text = String(body.body || "").trim().slice(0, 1000);
        if (!text) throw httpError("الرسالة فارغة", 400);
        const productId = String(body.productId || "").trim() || null;
        if (productId) {
          const { data: product, error: productError } = await sb
            .from("products")
            .select("id")
            .eq("id", productId)
            .maybeSingle();
          if (productError) throw mapError(productError);
          if (!product) throw httpError("المنتج غير موجود", 404);
        }

        const { data: inserted, error } = await sb
          .from("messages")
          .insert({
            from_id: me.id,
            to_id: peerId,
            body: text,
            product_id: productId,
          })
          .select("id")
          .single();
        if (error) throw mapError(error, "تعذّر إرسال الرسالة");

        const { data: row, error: fetchError } = await sb
          .from(TABLE.messages)
          .select("*")
          .eq("id", inserted.id)
          .single();
        if (fetchError) throw mapError(fetchError);
        return { message: messageOf(row, me.id) };
      }
    }

    /* ---- لوحة الإدارة ---- */
    if (pathname === "/api/admin/stats" && method === "GET") {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      if (!me.isAdmin) throw httpError("هذه الصفحة لمدير المنظمة فقط", 403);

      const countOf = (table) =>
        sb.from(table).select("id", { count: "exact", head: true });

      const [users, products, orders, pending, reviews, messages, completed, recentOrders, recentUsers] =
        await Promise.all([
          countOf(TABLE.profiles),
          countOf("products"),
          countOf("orders"),
          sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
          countOf("reviews"),
          countOf("messages"),
          sb.from("orders").select("total").eq("status", "completed"),
          sb.from(TABLE.orders).select("*").order("created_at", { ascending: false }).limit(5),
          sb.from(TABLE.profileStats).select("*").order("created_at", { ascending: false }).limit(5),
        ]);

      const revenue = (completed.data || []).reduce(
        (sum, row) => sum + (Number(row.total) || 0),
        0
      );

      return {
        stats: {
          users: users.count || 0,
          products: products.count || 0,
          orders: orders.count || 0,
          pendingOrders: pending.count || 0,
          revenue,
          reviews: reviews.count || 0,
          messages: messages.count || 0,
        },
        recentOrders: (recentOrders.data || []).map(orderOf),
        recentUsers: (recentUsers.data || []).map(pUser),
      };
    }

    if (pathname === "/api/admin/users" && method === "GET") {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      if (!me.isAdmin) throw httpError("هذه الصفحة لمدير المنظمة فقط", 403);
      const { data, error } = await sb
        .from(TABLE.profileStats)
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw mapError(error, "تعذّر تحميل الأعضاء");
      return {
        users: (data || []).map((row) => ({
          ...pUser(row),
          productCount: Number(row.product_count) || 0,
          salesCount: Number(row.sales_count) || 0,
          ordersCount: Number(row.orders_count) || 0,
        })),
        me: me.id,
      };
    }

    if (pathname === "/api/admin/reviews" && method === "GET") {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      if (!me.isAdmin) throw httpError("هذه الصفحة لمدير المنظمة فقط", 403);
      const { data, error } = await sb
        .from(TABLE.reviews)
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw mapError(error, "تعذّر تحميل التقييمات");
      return { reviews: (data || []).map(reviewOf) };
    }

    const adminUserMatch = pathname.match(/^\/api\/admin\/users\/([\w-]+)$/);
    if (adminUserMatch && method === "DELETE") {
      if (!me) throw httpError("يجب تسجيل الدخول أولاً", 401);
      if (!me.isAdmin) throw httpError("هذه الصفحة لمدير المنظمة فقط", 403);
      const { error } = await sb.rpc("admin_delete_user", { target: adminUserMatch[1] });
      if (error) {
        const msg = String(error.message || "");
        if (/self/i.test(msg)) throw httpError("لا يمكنك حذف حسابك الحالي", 400);
        if (/admin/i.test(msg)) throw httpError("لا يمكن حذف حساب مدير آخر", 400);
        if (/forbidden/i.test(msg)) throw httpError("هذه الصفحة لمدير المنظمة فقط", 403);
        throw mapError(error, "تعذّر حذف العضو");
      }
      return { ok: true };
    }

    throw httpError("المسار غير موجود", 404);
  }

  /* ---------- أدوات الواجهة ---------- */
  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function money(value) {
    return new Intl.NumberFormat("en-US").format(Number(value) || 0) + " د.ع";
  }

  function timeAgo(ts) {
    const diff = Math.max(0, Date.now() - Number(ts));
    const m = Math.floor(diff / 60000);
    if (m < 1) return "الآن";
    if (m < 60) return `قبل ${m} د`;
    const h = Math.floor(m / 60);
    if (h < 24) return `قبل ${h} س`;
    const d = Math.floor(h / 24);
    if (d === 1) return "أمس";
    if (d === 2) return "قبل يومين";
    if (d <= 10) return `قبل ${d} أيام`;
    return new Date(Number(ts)).toLocaleDateString("ar", {
      day: "numeric",
      month: "short",
    });
  }

  function clock(ts) {
    return new Date(Number(ts)).toLocaleTimeString("ar", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function dayLabel(ts) {
    const date = new Date(Number(ts));
    const today = new Date();
    const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((startOf(today) - startOf(date)) / 86400000);
    if (diffDays === 0) return "اليوم";
    if (diffDays === 1) return "أمس";
    return date.toLocaleDateString("ar", {
      day: "numeric",
      month: "long",
      year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
    });
  }

  function hueOf(str) {
    let hash = 0;
    for (let i = 0; i < String(str).length; i++) {
      hash = (hash * 31 + String(str).charCodeAt(i)) % 360;
    }
    return hash;
  }

  function avatarHTML(user, size = 34) {
    const name = (user && user.name) || "؟";
    const key = (user && (user.username || user.name)) || name;
    const hue = hueOf(key);
    const initial = esc(name.trim().charAt(0) || "؟");
    return `<span class="avatar" style="width:${size}px;height:${size}px;font-size:${Math.round(
      size * 0.4
    )}px;background:hsl(${hue} 70% 90%);color:hsl(${hue} 45% 30%)" aria-hidden="true">${initial}</span>`;
  }

  function verifiedHTML(user) {
    return user && user.verified
      ? '<span class="verified" title="حساب موثّق">✔</span>'
      : "";
  }

  function catClass(category) {
    return CAT_CLASS[category] || "cat-other";
  }

  function starsHTML(rating, showEmpty = true) {
    const rounded = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
    const filled = "★".repeat(rounded);
    const empty = showEmpty ? "☆".repeat(5 - rounded) : "";
    return `<span class="stars" aria-label="${Number(rating) || 0} من 5">${filled}${empty}</span>`;
  }

  const ORDER_STATUS = {
    pending: { label: "قيد الانتظار", cls: "st-pending" },
    confirmed: { label: "مؤكد", cls: "st-confirmed" },
    completed: { label: "مكتمل", cls: "st-completed" },
    cancelled: { label: "ملغى", cls: "st-cancelled" },
  };

  function orderStatusHTML(status) {
    const info = ORDER_STATUS[status] || { label: status, cls: "" };
    return `<span class="status-badge ${info.cls}">${esc(info.label)}</span>`;
  }

  function productCard(product) {
    const seller = product.seller || {};
    const rating = product.rating && product.rating.count
      ? `<div class="card-rating">${starsHTML(product.rating.avg)} <b>${product.rating.avg}</b> <span>(${product.rating.count})</span></div>`
      : "";
    const media = product.image
      ? `<img class="tile-img" src="${esc(product.image)}" alt="${esc(product.title)}" loading="lazy">`
      : `<span class="tile-emoji" aria-hidden="true">${esc(product.emoji || "📦")}</span>`;
    return `
      <a class="product-card" href="product.html?id=${encodeURIComponent(product.id)}">
        <div class="tile ${catClass(product.category)}${product.image ? " has-image" : ""}">
          ${media}
          <span class="cat-tag">${esc(product.category)}</span>
        </div>
        <div class="product-body">
          <div class="product-title">${esc(product.title)}</div>
          <div class="price">${money(product.price)}</div>
          ${rating}
          <div class="seller">
            ${avatarHTML(seller, 20)}
            <span>${esc(seller.name || "عضو")}</span>
            ${verifiedHTML(seller)}
          </div>
        </div>
      </a>`;
  }

  function toast(message, type) {
    let wrap = document.querySelector(".toast-wrap");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "toast-wrap";
      document.body.appendChild(wrap);
    }
    const el = document.createElement("div");
    el.className = "toast" + (type === "error" ? " error" : "");
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.transition = "opacity .3s, transform .3s";
      el.style.opacity = "0";
      el.style.transform = "translateY(6px)";
      setTimeout(() => el.remove(), 320);
    }, 2600);
  }

  let unreadCount = 0;

  function setUnread(count) {
    unreadCount = count;
    document.querySelectorAll("[data-unread]").forEach((el) => {
      if (count > 0) {
        el.textContent = count > 99 ? "99+" : String(count);
        el.style.display = "inline-grid";
      } else {
        el.style.display = "none";
      }
    });
  }

  async function refreshUnread() {
    const user = await getMe();
    if (!user) return setUnread(0);
    try {
      const data = await api("/api/conversations");
      if (Array.isArray(data.conversations)) setUnread(data.totalUnread || 0);
    } catch {}
  }

  function renderHeader(active) {
    const header = document.getElementById("site-header");
    if (!header) return Promise.resolve();
    const page = active || document.body.dataset.page || "";
    const navItem = (href, label, key, extra = "") =>
      `<a class="nav-link${page === key ? " active" : ""}" href="${href}">${label}${extra}</a>`;

    return getMe().then((user) => {
      const actions = user
        ? `<div class="user-menu">
             ${avatarHTML(user, 30)}
             <span class="user-name">${esc(user.name)}</span>
             ${
               user.isAdmin
                 ? '<a class="icon-btn admin-shortcut" href="admin.html" title="لوحة الإدارة" aria-label="لوحة الإدارة">⚙️</a>'
                 : ""
             }
             <button class="icon-btn" id="logout-btn" title="تسجيل الخروج" aria-label="تسجيل الخروج">⏻</button>
           </div>`
        : `<a class="btn btn-ghost" href="auth.html">دخول</a>
           <a class="btn btn-primary" href="auth.html?mode=signup">حساب جديد</a>`;

      header.innerHTML = `
        <div class="header-inner container">
          <a class="brand" href="index.html" aria-label="سوقنا — الرئيسية">
            <span class="brand-mark" aria-hidden="true">🛍️</span>
            <span class="brand-text"><strong>سوقنا</strong><small>سوق المنظمة والأعضاء</small></span>
          </a>
          <nav class="nav" aria-label="التنقل الرئيسي">
            ${navItem("index.html", "المنتجات", "home")}
            ${navItem("messages.html", "الرسائل", "messages", '<span class="nav-badge" data-unread style="display:none"></span>')}
            ${navItem("orders.html", "طلباتي", "orders")}
            ${navItem("sell.html", "أضف منتجاً", "sell")}
            ${user && user.isAdmin ? navItem("admin.html", "⚙️ الإدارة", "admin") : ""}
          </nav>
          <div class="header-actions">${actions}</div>
        </div>`;

      const logoutBtn = document.getElementById("logout-btn");
      if (logoutBtn) logoutBtn.addEventListener("click", logout);
      if (user) refreshUnread();
      return user;
    });
  }

  if (sb) {
    sb.auth.onAuthStateChange(() => {
      meCache = undefined;
    });
  }

  window.Souq = {
    api,
    getMe,
    requireUser,
    logout,
    esc,
    money,
    timeAgo,
    clock,
    dayLabel,
    avatarHTML,
    verifiedHTML,
    catClass,
    productCard,
    starsHTML,
    orderStatusHTML,
    ORDER_STATUS,
    toast,
    renderHeader,
    setUnread,
    refreshUnread,
    categories: CATEGORIES,
    configured,
  };
})();
