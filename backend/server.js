const { WebSocketServer } = require('ws');
const { executeCode } = require('./codeExecutor');

const PORT = 8081;
const wss = new WebSocketServer({
    port: PORT
});

const rooms = {};

function safeSend(ws, payload) {
    if (ws && ws.readyState === 1) {
        ws.send(JSON.stringify(payload));
    }
}

wss.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
        console.error(`Port ${PORT} is already in use. Stop the existing server process or run with a different port (e.g. PORT=8081).`);
        process.exit(1);
    }

    console.error('WebSocket server error:', error);
});

wss.on('listening', () => {
    console.log(`WebSocket server running on port ${PORT}`);
});

wss.on('connection', function(ws) {
    console.log('New client connected!');
    
    // Store user info on the ws object
    ws.roomId = null;
    ws.username = null;
    
    ws.on('message', async (message) => {
        try {
            const data = JSON.parse(message.toString());
            console.log('Message type:', data.type);

            if (data.type === 'join-room') {
                handleJoinRoom(ws, data);
            } else if (data.type === 'code-change') {
                handleCodeChange(ws, data);
            } else if (data.type === 'chat-message') {
                handleChatMessages(ws, data);
            } else if (data.type === 'language-change') {
                handleLanguageChange(ws, data);
            } else if (data.type === 'run-code') {
                await handleRunCode(ws, data);
            } else {
                safeSend(ws, { type: 'error', message: 'Unknown message type' });
            }
        } catch (error) {
            console.error('Message handling error:', error);
            safeSend(ws, { type: 'error', message: 'Failed to process request' });
        }
    });
    
    // Handle disconnect
    ws.on('close', () => {
        if (ws.roomId && rooms[ws.roomId]) {
            // Remove user from room
            rooms[ws.roomId].users = rooms[ws.roomId].users.filter(
                user => user.username !== ws.username
            );
            
            // Notify everyone else
            rooms[ws.roomId].users.forEach((user) => {
                safeSend(user.ws, {
                    type: "user-left",
                    username: ws.username
                });
            });
            
            console.log(`${ws.username} left room ${ws.roomId}`);
            
            // Clean up empty rooms
            if (rooms[ws.roomId].users.length === 0) {
                delete rooms[ws.roomId];
                console.log(`Room ${ws.roomId} deleted (empty)`);
            }
        }
    });
});

function handleJoinRoom(ws, data) {
    const { username, roomId, password } = data;

    if (!username || !roomId || !password) {
        safeSend(ws, { type: 'error', message: 'Missing room credentials' });
        return;
    }
    
    // Check if room exists
    if (rooms[roomId]) {
        // Room EXISTS - check password
        if (rooms[roomId].password !== password) {
            safeSend(ws, {
                type: 'error', 
                message: 'Wrong password!' 
            });
            return;
        }
    } else {
        // Room DOESN'T EXIST - create it
        rooms[roomId] = {
            password: password,
            code: '// Start coding together!',
            language: 'javascript',
            users: [],
            chatHistory: []
        };
    }
    
    // Store user info
    ws.roomId = roomId;
    ws.username = username;
    
    // Add user to room
    rooms[roomId].users.push({
        username: username,
        ws: ws
    });
    
    console.log(`${username} joined room ${roomId}`);
    
    // Send room data to the user who just joined
    safeSend(ws, {
        type: 'room-joined',
        code: rooms[roomId].code,
        language: rooms[roomId].language,
        users: rooms[roomId].users.map(u => u.username),
        chatHistory: rooms[roomId].chatHistory
    });
    
    // Notify everyone else in the room
    rooms[roomId].users.forEach((user) => {
        if (user.ws !== ws) {
            safeSend(user.ws, {
                type: 'user-joined',
                username: username
            });
        }
    });
}

function handleCodeChange(ws, data) {
    const { roomId, code } = data;
    if (!rooms[roomId]) {
        safeSend(ws, { type: 'error', message: 'Room not found' });
        return;
    }

    rooms[roomId].code = code;
    
    rooms[roomId].users.forEach((user) => {
        if (user.ws !== ws) {
            safeSend(user.ws, {
                type: 'code-update',
                code: code
            });
        }
    });
}

function handleChatMessages(ws, data) {
    const { message, username, roomId } = data;
    if (!rooms[roomId]) {
        safeSend(ws, { type: 'error', message: 'Room not found' });
        return;
    }
    
    // Save to chat history
    rooms[roomId].chatHistory.push({
        username: username,
        message: message,
        timestamp: Date.now()
    });
    
    // Broadcast to everyone
    rooms[roomId].users.forEach((user) => {
        safeSend(user.ws, {
            type: "chat-message",
            username: username,
            message: message
        });
    });
}

function handleLanguageChange(ws, data) {
    const { language, roomId } = data;
    if (!rooms[roomId]) {
        safeSend(ws, { type: 'error', message: 'Room not found' });
        return;
    }

    rooms[roomId].language = language;
    
    // Broadcast to everyone
    rooms[roomId].users.forEach((user) => {
        safeSend(user.ws, {
            type: "language-change",
            language: language
        });
    });
}

async function handleRunCode(ws, data) {
    const { roomId, code, language, input } = data;
    if (!rooms[roomId]) {
        safeSend(ws, { type: 'error', message: 'Room not found' });
        return;
    }
    
    console.log(`Running ${language} code for room ${roomId}`);
    
    // Execute code
    const result = await executeCode(code, language, input);
    
    // Send result back to everyone in the room
    rooms[roomId].users.forEach((user) => {
        safeSend(user.ws, {
            type: 'code-output',
            output: result.output,
            success: result.success
        });
    });
}

