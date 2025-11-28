import express from 'express'
import pool from './db.js'
import jwt from "jsonwebtoken";
import bcrypt, { hash } from "bcrypt";
import { v4 as uuidv4 } from "uuid";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";

dotenv.config();
const app = express()
const port = 3000 || process.env.PORT

app.use(cookieParser());
function generateAccessToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: "15m" }
  );
}
function generateRefreshToken(user) {
  return jwt.sign(
    { id: user.id },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: "7d" }
  );
}
const normalizeUrl = (url) => {
  try {
    return encodeURI(url);
  } catch (e) {
    return null; // si no se puede encodear, devolvés null
  }
};
const decodeIfNeeded = (url) => {
  try {
    return decodeURI(url);
  } catch (e) {
    return url; // si falla, devolvés tal cual
  }
};
// Middleware para validar token backend
function authMiddleware(req, res, next) {
  const header = req.headers["authorization"];
  if (!header) return res.status(401).json({ error: "No token provided" });

  const token = header.split(" ")[1];

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: "Invalid token" });

    req.user = user;
    next();
  });
}
app.use(express.json());
// 📌 Registro
app.post("/api/register", async (req, res) => {
  try {
    const { email, password, username } = req.body;
    if (!email || !password || !username) {
      return res.status(400).json({ error: "Faltan datos" });
    }
    const hashed = await bcrypt.hash(password, 10);
    const custom_id = uuidv4();
    const result = await pool.query(
      "INSERT INTO users (email, password, username, custom_id) VALUES ($1, $2, $3, $4) RETURNING id, email, username, custom_id",
      [email, hashed, username, custom_id]
    );

    res.json({ message: "User registered", user: result.rows[0] });
  } catch (error) {
    // Error por duplicado (codigo de Postgres: 23505)
    if (error.code === "23505") {
      const { email, password, username } = req.body;

      const hashed = await bcrypt.hash(password, 10);
      const custom_id = uuidv4();
      const result = await pool.query(
        "INSERT INTO users (email, password, username, custom_id) VALUES ($1, $2, $3, $4) RETURNING id, email, username, custom_id",
        [email, hashed, username, custom_id]
      );
      res.json({ message: "User registered", user: result.rows[0] });
    }

    console.error(error);
    res.status(500).json({ error: "Error del servidor" });
  }
});
app.post("/api/login", async (req, res) => {
  const { email, password } = req.body;

  const result = await pool.query(
    "SELECT * FROM users WHERE email = $1",
    [email]
  );

  const user = result.rows[0];

  if (!user) return res.status(400).json({ error: "User not found" });

  const match = await bcrypt.compare(password, user.password);
  if (!match) return res.status(400).json({ error: "Wrong password" });
  if (user.is_blocked) return res.status(403).json({ error: "User is blocked" });

  const accessToken = generateAccessToken(user);
  const refreshToken = generateRefreshToken(user);

  // Guardamos el refresh token
  await pool.query(
    "INSERT INTO refresh_tokens (user_id, token, expires_at) VALUES ($1, $2, NOW() + INTERVAL '7 days')",
    [user.id, refreshToken]
  );

  res.cookie("refreshToken", refreshToken, {
    httpOnly: true,
    secure: false, //http
    sameSite: "strict",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 días
  });

  // devolver solo el access token al cliente
  res.json({
    accessToken
  });
});

// 📌 Refrescar token
app.post("/refresh", async (req, res) => {
  const { refreshToken } = req.body;

  if (!refreshToken) return res.status(401).json({ error: "No token provided" });

  // Verificar si existe en la base de datos
  const stored = await pool.query(
    "SELECT * FROM refresh_tokens WHERE token = $1 AND expires_at > NOW()",
    [refreshToken]
  );

  if (stored.rowCount === 0)
    return res.status(403).json({ error: "Invalid refresh token" });

  jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: "Invalid token" });

    const newAccessToken = generateAccessToken({ id: user.id });

    res.json({ accessToken: newAccessToken });
  });
});

app.get('/api/posts', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;
    const offset = parseInt(req.query.offset) || 0;
    const result = await pool.query('SELECT * FROM posts ORDER BY created_at DESC LIMIT $1 OFFSET $2', [limit, offset]);
    const resultImages = await pool.query('SELECT * FROM images WHERE id = ANY(SELECT main_image_id FROM posts ORDER BY created_at DESC LIMIT $1 OFFSET $2)', [limit, offset]);
    res.json({
      success: true,
      posts: result.rows,
      resultImages: resultImages.rows,
      limit,
      offset
    });
  } catch (error) {
    console.log('hola');

    console.error(error);
    res.status(500).json({ error: 'Error del servidor' });
  }
})

app.get('/api/posts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const postRes = await pool.query('SELECT * FROM posts WHERE id = $1', [id]);
    if (postRes.rowCount === 0) {
      return res.status(404).json({ message: 'Post no encontrado' });
    }
    const post = postRes.rows[0];
    const paragraphsRes = await pool.query('SELECT * FROM paragraphs WHERE post_id = $1 ORDER BY paragraph_index', [id]);
    const paragraphs = paragraphsRes.rows;
    const imagesRes = await pool.query(`
  SELECT * FROM images
  WHERE id = ANY (
    SELECT image_id
    FROM paragraphs
    WHERE post_id = $1
    AND image_id IS NOT NULL
  )
`, [id]);
    const images = imagesRes.rows.map(img => ({
      ...img,
      url: decodeIfNeeded(img.url)
    }));
    res.json({
      success: true,
      post,
      paragraphs,
      images
    });
  } catch (error) {

  }
});

app.post('/api/posts', authMiddleware, async (req, res) => {
  try {
    const { forms } = req.body;
    // userId, title principal, slug, main_image_id
    const postMain = forms[0];
    const urlMain = postMain.main_image_url ? normalizeUrl(postMain.main_image_url) : null;
    const postResult = await pool.query(
      'INSERT INTO posts (user_id, title, slug, main_image_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [postMain.user_id, postMain.tittle, postMain.slug, urlMain]
    );
    const postId = postResult.rows[0].id;
    await Promise.all(
      forms.slice(1).map(async (form, index) => {
        const url = form.url ? normalizeUrl(form.url) : null;
        const imageResult = await pool.query(
          'INSERT INTO images (url, alt_text, order_index) VALUES ($1, $2, $3) RETURNING id',
          [url, form.alt_text, index]
        );

        const imageId = imageResult.rows[0].id;

        await pool.query(
          'INSERT INTO paragraphs (post_id, tittle, caption, image_id, text, paragraph_index) VALUES ($1, $2, $3, $4, $5, $6)',
          [postId, form.tittle, form.caption, imageId, form.text, index]
        );
      })
    );

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error del servidor' });
  }
});
app.listen(port, () => {
  console.log(`Example app listening on port ${port}`)
})
