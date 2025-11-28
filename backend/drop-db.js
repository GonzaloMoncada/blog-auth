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
        console.log('Borrando database si existe...')
        await client.query(`DROP DATABASE IF EXISTS blog`)
        console.log('Database borrada')

        // Nos desconectamos del primer client
        await client.end()
    } catch (error) {
        console.error('Error creando la base de datos:', error)
    }
}

main()