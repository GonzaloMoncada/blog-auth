import { Client } from 'pg'

const client = new Client({
    host: 'localhost',
    port: 5432,
    user: 'postgres', // tu usuario
    // password: '', // como no tenés, no ponerlo
    database: 'postgres' // la DB de mantenimiento
})

async function main() {
    try {
        await client.connect()

        // Crear la base de datos
        console.log('Creando database...')
        await client.query(`CREATE DATABASE blog`)
        console.log('Database creada')

        // Nos desconectamos del primer client
        await client.end()

        // Ahora conectamos a la DB nueva para crear las tablas
        const dbClient = new Client({
            host: 'localhost',
            port: 5432,
            user: 'postgres',
            database: 'blog'
        })

        await dbClient.connect()

        console.log('Creando tablas...')

        await dbClient.query(`
create table users (
  id bigint primary key generated always as identity,
  username text not null unique,
  password text not null,
  email text not null unique,
  is_blocked boolean default false,
  custom_id text unique
);

create table refresh_tokens (
  id bigint primary key generated always as identity,
  user_id bigint references users (id) on delete cascade,
  token text not null,
  expires_at timestamp with time zone not null
);

create table images (
  id bigint primary key generated always as identity,
  url text,
  alt_text text,
  order_index integer
        );

create table posts (
  id bigint primary key generated always as identity,
  user_id bigint references users (id) on delete set null,
  title text not null,
  slug text not null unique,
  views_count bigint default 0,
  likes_count bigint default 0,
  main_image_id bigint references images (id) on delete set null,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table paragraphs (
  id bigint primary key generated always as identity,
  post_id bigint references posts (id) on delete cascade,
  title text,
  caption text,
  image_id bigint references images (id) on delete set null,
  text text,
  paragraph_index int
);      
`)

        console.log('Tablas creadas')

        await dbClient.end()
        console.log('Setup completado exitosamente')

    } catch (err) {
        console.error(err)
    }
}

main()
