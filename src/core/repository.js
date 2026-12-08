/* Repositório Supabase. Métodos usam a sessão atual e são protegidos por RLS. */
(() => {
  const client = () => {
    const c = window.NC_SUPABASE?.client;
    if (!c) throw new Error('Supabase não configurado. Edite src/core/supabase-config.js.');
    return c;
  };
  const requireUser = async () => {
    const c = client();
    const { data, error } = await c.auth.getUser();
    if (error) throw error;
    if (!data.user) throw new Error('É necessário entrar para continuar.');
    return data.user;
  };

  window.NC_REPOSITORY = {
    async listPosts({ limit = 30, before = null } = {}) {
      const c = client();
      let query = c.from('posts').select('id, author_id, body, media_path, created_at, profiles(full_name, role, avatar_url), post_comments(count), post_likes(count)')
        .order('created_at', { ascending: false }).limit(limit);
      if (before) query = query.lt('created_at', before);
      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },
    async createPost({ body, mediaPath = null }) {
      const user = await requireUser();
      const { data, error } = await client().from('posts')
        .insert({ author_id: user.id, body: String(body || '').trim(), media_path: mediaPath })
        .select('id, author_id, body, media_path, created_at').single();
      if (error) throw error;
      return data;
    },
    async addComment(postId, body) {
      const user = await requireUser();
      const { data, error } = await client().from('post_comments')
        .insert({ post_id: postId, author_id: user.id, body: String(body || '').trim() })
        .select('id, post_id, author_id, body, created_at').single();
      if (error) throw error;
      return data;
    },
    async setLike(postId, liked) {
      const user = await requireUser();
      const c = client();
      if (liked) {
        const { error } = await c.from('post_likes').upsert({ post_id: postId, user_id: user.id }, { onConflict: 'post_id,user_id', ignoreDuplicates: true });
        if (error) throw error;
      } else {
        const { error } = await c.from('post_likes').delete().eq('post_id', postId).eq('user_id', user.id);
        if (error) throw error;
      }
    },
    async listActivities({ classId = null } = {}) {
      let query = client().from('activities').select('id, class_id, title, description, due_at, points, created_at, classes(name)')
        .order('created_at', { ascending: false });
      if (classId) query = query.eq('class_id', classId);
      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },
    async submitActivity(activityId, { text = '', filePath = null } = {}) {
      const user = await requireUser();
      const c = client();
      const values = { text: String(text).trim(), file_path: filePath };
      const { data: existing, error: lookupError } = await c.from('submissions')
        .select('id').eq('activity_id', activityId).eq('student_id', user.id).maybeSingle();
      if (lookupError) throw lookupError;
      let result;
      if (existing) {
        result = await c.from('submissions').update(values).eq('id', existing.id)
          .select('id, activity_id, student_id, text, file_path, submitted_at, score, feedback').single();
      } else {
        result = await c.from('submissions').insert({ ...values, activity_id: activityId, student_id: user.id })
          .select('id, activity_id, student_id, text, file_path, submitted_at, score, feedback').single();
      }
      if (result.error) throw result.error;
      return result.data;
    },
    async gradeSubmission(submissionId, score, feedback = '') {
      const { error } = await client().rpc('grade_submission', {
        submission_uuid: submissionId, awarded_score: score, teacher_feedback: feedback
      });
      if (error) throw error;
    }
  };
})();
