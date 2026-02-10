const { exec } = require('child_process');
const fs = require('fs').promises;
const os = require('os');
const path = require('path');

// Execute code based on language
async function executeCode(code, language, input = '') {
    try {
        switch (language) {
            case 'javascript':
                return await executeJavaScript(code, input);
            case 'python':
                return await executePython(code, input);
            case 'java':
                return await executeJava(code, input);
            case 'cpp':
                return await executeCpp(code, input);
            default:
                return { success: false, output: 'Language not supported' };
        }
    } catch (error) {
        return { success: false, output: error.message };
    }
}

async function createExecutionDir() {
    return fs.mkdtemp(path.join(os.tmpdir(), 'codewithme-'));
}

async function cleanupExecutionDir(tempDir) {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
}

function buildExecResult(error, stdout, stderr) {
    if (error) {
        if (error.killed) {
            return { success: false, output: 'Execution timeout (5s limit)' };
        }
        return { success: false, output: stderr || error.message };
    }
    return { success: true, output: stdout };
}

// Execute JavaScript
async function executeJavaScript(code, input) {
    return new Promise((resolve) => {
        let tempDir;
        let tempFile;

        const wrappedCode = `
const input = ${JSON.stringify(input)};
${code}
`;

        createExecutionDir()
            .then((dir) => {
                tempDir = dir;
                tempFile = path.join(tempDir, 'temp.js');
                return fs.writeFile(tempFile, wrappedCode);
            })
            .then(() => {
                exec(`node "${tempFile}"`, { timeout: 5000 }, async (error, stdout, stderr) => {
                    await cleanupExecutionDir(tempDir);
                    resolve(buildExecResult(error, stdout, stderr));
                });
            })
            .catch(async (err) => {
                await cleanupExecutionDir(tempDir);
                resolve({ success: false, output: err.message });
            });
    });
}

// Execute Python
async function executePython(code, input) {
    return new Promise((resolve) => {
        let tempDir;
        let tempFile;
        const pythonCommand = process.platform === 'win32' ? 'python' : 'python3';

        createExecutionDir()
            .then((dir) => {
                tempDir = dir;
                tempFile = path.join(tempDir, 'temp.py');
                return fs.writeFile(tempFile, code);
            })
            .then(() => {
                const child = exec(
                    `${pythonCommand} "${tempFile}"`,
                    { timeout: 5000 },
                    async (error, stdout, stderr) => {
                        await cleanupExecutionDir(tempDir);
                        resolve(buildExecResult(error, stdout, stderr));
                    }
                );

                if (input) {
                    child.stdin.write(input + '\n');
                    child.stdin.end();
                }
            })
            .catch(async (err) => {
                await cleanupExecutionDir(tempDir);
                resolve({ success: false, output: err.message });
            });
    });
}

// Execute Java
async function executeJava(code, input) {
    return new Promise((resolve) => {
        const className = extractJavaClassName(code) || 'Main';
        let tempDir;
        let tempFile;

        createExecutionDir()
            .then((dir) => {
                tempDir = dir;
                tempFile = path.join(tempDir, `${className}.java`);
                return fs.writeFile(tempFile, code);
            })
            .then(() => {
                exec(`javac "${tempFile}"`, { timeout: 5000 }, (compileError, compileStdout, compileStderr) => {
                    if (compileError) {
                        cleanupExecutionDir(tempDir).then(() => {
                            resolve({ success: false, output: compileStderr || compileError.message });
                        });
                        return;
                    }

                    const child = exec(
                        `java -cp "${tempDir}" ${className}`,
                        { timeout: 5000 },
                        async (error, stdout, stderr) => {
                            await cleanupExecutionDir(tempDir);
                            resolve(buildExecResult(error, stdout, stderr));
                        }
                    );

                    if (input) {
                        child.stdin.write(input + '\n');
                        child.stdin.end();
                    }
                });
            })
            .catch(async (err) => {
                await cleanupExecutionDir(tempDir);
                resolve({ success: false, output: err.message });
            });
    });
}

// Execute C++
async function executeCpp(code, input) {
    return new Promise((resolve) => {
        let tempDir;
        let tempFile;
        let outputFile;
        const binaryName = process.platform === 'win32' ? 'program.exe' : 'program';

        createExecutionDir()
            .then((dir) => {
                tempDir = dir;
                tempFile = path.join(tempDir, 'temp.cpp');
                outputFile = path.join(tempDir, binaryName);
                return fs.writeFile(tempFile, code);
            })
            .then(() => {
                exec(
                    `g++ "${tempFile}" -o "${outputFile}"`,
                    { timeout: 5000 },
                    (compileError, compileStdout, compileStderr) => {
                        if (compileError) {
                            cleanupExecutionDir(tempDir).then(() => {
                                resolve({ success: false, output: compileStderr || compileError.message });
                            });
                            return;
                        }

                        const child = exec(
                            `"${outputFile}"`,
                            { timeout: 5000 },
                            async (error, stdout, stderr) => {
                                await cleanupExecutionDir(tempDir);
                                resolve(buildExecResult(error, stdout, stderr));
                            }
                        );

                        if (input) {
                            child.stdin.write(input + '\n');
                            child.stdin.end();
                        }
                    }
                );
            })
            .catch(async (err) => {
                await cleanupExecutionDir(tempDir);
                resolve({ success: false, output: err.message });
            });
    });
}

// Extract class name from Java code
function extractJavaClassName(code) {
    const match = code.match(/public\s+class\s+(\w+)/);
    return match ? match[1] : null;
}

module.exports = { executeCode };
