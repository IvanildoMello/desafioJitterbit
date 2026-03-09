// Importação das bibliotecas e dependências da aplicação
const express = require('express');
const cors = require('cors');
const db = require('./database');

// Inicializando o aplicativo Express
const app = express();

// Configurando os middlewares do servidor
app.use(cors()); // Permite requisições de outras origens
app.use(express.json()); // Permite o recebimento e leitura de JSON no corpo das requisições

const PORT = 3000;

/**
 * 1. CRIAR PEDIDO (POST /order) - Obrigado no Desafio
 * Recebe o payload do pedido e adiciona no banco SQLite.
 */
app.post('/order', (req, res) => {
    // Extrai as informações recebidas do corpo da requisição (JSON)
    const { numeroPedido, valorTotal, dataCriacao, items } = req.body;

    // Validação de entrada
    if (!numeroPedido) {
        return res.status(400).json({ erro: 'O campo numeroPedido é obrigatório' });
    }

    db.serialize(() => {
        // Inicia a transação para manter a integridade dos dados (Tabelas Order e Items)
        db.run("BEGIN TRANSACTION");
        
        // Insere o registro principal na tabela Order
        const dadosPedido = [numeroPedido, valorTotal, dataCriacao];
        db.run(`INSERT INTO 'Order' (orderId, value, creationDate) VALUES (?, ?, ?)`, dadosPedido, function(erro) {
            if (erro) {
                db.run("ROLLBACK");
                return res.status(500).json({ erro: 'Falha ao criar o pedido principal', detalhes: erro.message });
            }
            
            // Se houverem itens acompanhando o pedido, o código os insere
            if (items && Array.isArray(items) && items.length > 0) {
                const queryItens = db.prepare(`INSERT INTO Items (orderId, productId, quantity, price) VALUES (?, ?, ?, ?)`);
                let falhaEmAlgumItem = false;
                
                items.forEach(item => {
                    const paramsItem = [numeroPedido, item.idItem, item.quantidadeItem, item.valorItem];
                    queryItens.run(paramsItem, (erroNoItem) => {
                        if (erroNoItem) falhaEmAlgumItem = erroNoItem;
                    });
                });
                
                queryItens.finalize((erroAoFinalizar) => {
                    if (falhaEmAlgumItem || erroAoFinalizar) {
                        db.run("ROLLBACK");
                        return res.status(500).json({ erro: 'Falha ao inserir os itens do pedido. Toda a requisição foi revertida.' });
                    }
                    db.run("COMMIT"); // Confirma todas as operações de sucesso no banco de dados
                    return res.status(201).json({ mensagem: 'Pedido criado com sucesso', idPedido: numeroPedido });
                });
            } else {
                db.run("COMMIT");
                return res.status(201).json({ mensagem: 'Pedido criado com sucesso (nenhum item recebido)', idPedido: numeroPedido });
            }
        });
    });
});

/**
 * 2. LISTAR PEDIDOS (GET /order/list) - Opcional no Desafio
 * Retorna todos os pedidos contidos na tabela principal de banco de dados
 */
app.get('/order/list', (req, res) => {
    db.all(`SELECT * FROM 'Order'`, [], (erro, resultadoListaPedidos) => {
        if (erro) {
            return res.status(500).json({ erro: 'Falha ao obter listagem de registros' });
        }
        return res.json(resultadoListaPedidos);
    });
});

/**
 * 3. OBTER DADOS DO PEDIDO PELO ID (GET /order/:id) - Obrigatório no Desafio
 * Transforma o formato relacional armazenado de volta para um formato aninhado
 */
app.get('/order/:id', (req, res) => {
    // Parâmetro resgatado da URL (Ex: /order/v10089016vdb)
    const idDoPedidoUrl = req.params.id;
    
    // Busca do pedido original na tabela-mãe
    db.get(`SELECT * FROM 'Order' WHERE orderId = ?`, [idDoPedidoUrl], (erroPrincipal, registroPrincipal) => {
        if (erroPrincipal) return res.status(500).json({ erro: 'Erro interno na aquisição' });
        if (!registroPrincipal) return res.status(404).json({ erro: 'Nenhum pedido atrelado a este Identificador' });
        
        // Busca paralela por todos os itens associados via orderId
        db.all(`SELECT * FROM Items WHERE orderId = ?`, [idDoPedidoUrl], (erroAoBuscarItens, resultadoItens) => {
             if (erroAoBuscarItens) return res.status(500).json({ erro: 'Erro interno ao consultar itens atrelados' });
             
             /**
              * RETORNO NO FORMATO DEFINIDO NO DESAFIO
              * Foi realizado o mapping correto das tabelas retornadas do banco
              */
             return res.json({
                 orderId: registroPrincipal.orderId,
                 value: registroPrincipal.value,
                 creationDate: registroPrincipal.creationDate,
                 items: resultadoItens.map(itemIndividual => ({
                     productId: itemIndividual.productId,
                     quantity: itemIndividual.quantity,
                     price: itemIndividual.price
                 }))
             });
        });
    });
});

/**
 * 4. ATUALIZAR PEDIDO (PUT /order/:id) - Opcional no Desafio
 * Atualiza campos ou informações em itens presentes neste pedido específico
 */
app.put('/order/:id', (req, res) => {
    const parametroIdUrl = req.params.id;
    const { valorTotal, dataCriacao, items } = req.body;
    
    db.serialize(() => {
        db.run("BEGIN TRANSACTION");
        
        let updatesSql = [];
        let paramsSql = [];
        
        // Adiciona as queries aos poucos baseando-se no que for repassado
        if (valorTotal !== undefined) {
             updatesSql.push("value = ?");
             paramsSql.push(valorTotal);
        }
        if (dataCriacao !== undefined) {
             updatesSql.push("creationDate = ?");
             paramsSql.push(dataCriacao);
        }
        
        if (updatesSql.length > 0) {
             paramsSql.push(parametroIdUrl);
             db.run(`UPDATE 'Order' SET ${updatesSql.join(', ')} WHERE orderId = ?`, paramsSql, function(erroAoFazerUpdateMaster) {
                 if (erroAoFazerUpdateMaster) {
                     db.run("ROLLBACK");
                     return res.status(500).json({ erro: 'Houve inconsistência na atualização do pedido central'});
                 }
                 // Prossegue para atualizar os itens no banco
                 processarEdicaoDeItens(db, parametroIdUrl, items, res);
             });
        } else {
             // Cai direto se informar puramente remapeamentos dos itens no payload
             processarEdicaoDeItens(db, parametroIdUrl, items, res);
        }
    });
});

/**
 * Função utilitária destinada à substituição total dos registros dependentes (Items) durante um processo de GET/PUT
 */
function processarEdicaoDeItens(conexaoBanco, identificadorDoPai, arrayDeItens, res) {
    if (arrayDeItens && Array.isArray(arrayDeItens)) {
        // Esvazia os itens antigamente amarrados
        conexaoBanco.run(`DELETE FROM Items WHERE orderId = ?`, [identificadorDoPai], (erroDeleteItens) => {
             if (erroDeleteItens) {
                 conexaoBanco.run("ROLLBACK");
                 return res.status(500).json({ erro: 'Problemas durantes a limpeza prévia dos itens da ordem antiga' });
             }
             
             // Reescreve todos eles do absoluto zero a fim de refletir 1:1 com o Body da requisição mais recente PUT
             if (arrayDeItens.length > 0) {
                 const preparacaoComandoInsert = conexaoBanco.prepare(`INSERT INTO Items (orderId, productId, quantity, price) VALUES (?, ?, ?, ?)`);
                 let registroDeFalhasRecorrentes = false;
                 
                 arrayDeItens.forEach(cadaItem => {
                     const pId = cadaItem.idItem !== undefined ? cadaItem.idItem : cadaItem.productId;
                     const qte = cadaItem.quantidadeItem !== undefined ? cadaItem.quantidadeItem : cadaItem.quantity;
                     const prc = cadaItem.valorItem !== undefined ? cadaItem.valorItem : cadaItem.price;
                     
                     preparacaoComandoInsert.run([identificadorDoPai, pId, qte, prc], (erroEspecificoNestaInsercao) => {
                         if (erroEspecificoNestaInsercao) registroDeFalhasRecorrentes = erroEspecificoNestaInsercao;
                     });
                 });
                 
                 preparacaoComandoInsert.finalize((erroFinalizandoProcessoBatchMultiplo) => {
                     if (registroDeFalhasRecorrentes || erroFinalizandoProcessoBatchMultiplo) {
                         conexaoBanco.run("ROLLBACK");
                         return res.status(500).json({ erro: 'Algo impediu que inserissemos os seus novos sub-itens da ordem atualizada' });
                     }
                     // Sem empecilhos - Confirmado com integridade!
                     conexaoBanco.run("COMMIT");
                     return res.json({ mensagem: 'Rotina de Atualização Integral executada!' });
                 });
             } else {
                 conexaoBanco.run("COMMIT");
                 return res.json({ mensagem: 'Atualizado. Todos itens relacionados removidos com as pendências do array vazio' });
             }
        });
    } else {
        // Nenhuma alteração passada diretamente à sub-árvore items
        conexaoBanco.run("COMMIT");
        return res.json({ mensagem: 'Apenas os parâmetros raiz sofreram alterações com êxito' });
    }
}

/**
 * 5. EXCLUIR PEDIDO (DELETE /order/:id) - Opcional no Desafio
 * Permite exclusão limpa do registro base e das foreign keys derivadas (em modo cascata)
 */
app.delete('/order/:id', (req, res) => {
    const urlIdBase = req.params.id;
    
    db.serialize(() => {
        // Encerra atividades dependentes do orderId repassado
        db.run("BEGIN TRANSACTION");
        db.run(`DELETE FROM Items WHERE orderId = ?`, [urlIdBase], (erroApagarItens) => {
            if (erroApagarItens) {
                db.run("ROLLBACK");
                return res.status(500).json({ erro: 'Cancelado devido impossibilidade de remover entidades ligadas a esse pedido' });
            }
            
            // Depois destrói sua árvore principal
            db.run(`DELETE FROM 'Order' WHERE orderId = ?`, [urlIdBase], function(erroApagarRaiz) {
                 if (erroApagarRaiz) {
                     db.run("ROLLBACK");
                     return res.status(500).json({ erro: 'Surgiu uma restrição ou conflito interno impeditiva(o)' });
                 }
                 if (this.changes === 0) {
                     db.run("ROLLBACK");
                     // Caso ele perca nenhum elemento contido anteriormente
                     return res.status(404).json({ erro: 'Nenhum Cadastro Válido encontrado correspondente às definições em sua URI HTTP' });
                 }
                 
                 // Processo irreversível terminado sem dores de cabeça!
                 db.run("COMMIT");
                 return res.json({ mensagem: 'Remoção Total Do Seu Histórico Concluída' });
            });
        });
    });
});

/**
 * Inicia a instância do serviço para escutar chamadas por requisições locais (Via localhost:porta)
 */
app.listen(PORT, () => {
    console.log(`\n===========================================`);
    console.log(` O Servidor para Pedidos Está Online!`);
    console.log(` Conectado em: http://localhost:${PORT}`);
    console.log(`===========================================\n`);
});
