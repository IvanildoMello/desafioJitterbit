const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// Define o caminho absoluto para o arquivo do banco de dados (orders.db)
const dbPath = path.resolve(__dirname, 'orders.db');

// Inicializa a conexão com o banco de dados SQLite
const db = new sqlite3.Database(dbPath, (erro) => {
    if (erro) {
        // Exibe erro no console caso a conexão falhe
        console.error('Erro ao conectar ao banco de dados:', erro.message);
    } else {
        // Confirma a conexão bem-sucedida
        console.log('Banco de dados SQLite conectado com sucesso.');
        
        // Garante que os comandos de criação de tabelas ocorram sequencialmente
        db.serialize(() => {
            // Cria a tabela de Pedidos (Order)
            db.run(`CREATE TABLE IF NOT EXISTS 'Order' (
                orderId TEXT PRIMARY KEY,
                value REAL,
                creationDate TEXT
            )`);
            
            // Cria a tabela de Itens (Items) e o relacionamento com a tabela de Pedidos (Foreign Key)
            db.run(`CREATE TABLE IF NOT EXISTS Items (
                orderId TEXT,
                productId TEXT,
                quantity INTEGER,
                price REAL,
                FOREIGN KEY (orderId) REFERENCES 'Order'(orderId) ON DELETE CASCADE
            )`);
            
            // Habilita o suporte a chaves estrangeiras (Foreign Keys) no SQLite
            db.run("PRAGMA foreign_keys = ON;");
        });
    }
});

// Exporta o banco de dados para uso no servidor central
module.exports = db;





// AQUI DEIXEI PARA CASO QUEIRA USAR OUTRO BANCO DE DADOS - ALEM DISSO TENHO OUTROS PROJETOS DO MEU GIT, QUER VER?
https://github.com/IvanildoMello

OBRIGADO PELA OPORTUNIDADE DE PARTICIPAR DO PROCESSO SELETIVO!