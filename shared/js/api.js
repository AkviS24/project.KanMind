function setAuthCredentials(token, userId, email, fullname, isGuest = false) {
    localStorage.setItem('auth-token', token);
    localStorage.setItem('auth-user-id', userId);
    localStorage.setItem('auth-email', email);
    localStorage.setItem('auth-fullname', fullname);
    if (isGuest) {
        localStorage.setItem('auth-demo-session', 'true');
    } else {
        localStorage.removeItem('auth-demo-session');
    }
}

function removeAuthCredentials() {
    localStorage.removeItem('auth-token');
    localStorage.removeItem('auth-user-id');
    localStorage.removeItem('auth-email');
    localStorage.removeItem('auth-fullname');
    localStorage.removeItem('auth-demo-session');
}

function getApiBaseUrl() {
    return localStorage.getItem('auth-demo-session') === 'true'
        ? DEMO_API_BASE_URL
        : API_BASE_URL;
}

function getAuthToken() {
    return localStorage.getItem('auth-token');
}

function getAuthUserId() {
    return localStorage.getItem('auth-user-id');
}

function getAuthEmail() {
    return localStorage.getItem('auth-email');
}

function getAuthFullname() {
    return localStorage.getItem('auth-fullname');
}

function getAuthUser(){
    let fullname = getAuthFullname();
    let user = {
        "id": getAuthUserId(),
        "initials": getInitials(fullname),
        "fullname": fullname,
        "email":getAuthEmail()
    }
    return user
}

async function checkMailAddress(mail){
    // let mailResp = await getData(`${MAIL_CHECK_URL}?email=${encodeURIComponent(mail)}`);
    let mailResp = await getData(`${MAIL_CHECK_URL}?email=${mail}`);
    if (mailResp.ok) {
        return mailResp.data;
    } else {
        return false
    }
}

function createHeaders() {
    const headers = {};

    const token = getAuthToken();
    if (token) {
        headers['Authorization'] = `Token ${token}`;
    }

    return headers;
}

function getErrorMessage(error) {
    let errorMessage = 'Network error';

    if (error instanceof TypeError) {
        errorMessage = 'There was an issue with the request or network connection.';
    } else if (error instanceof SyntaxError) {
        errorMessage = 'Response was not valid JSON.';
    } else if (error.message.includes('Failed to fetch')) {
        errorMessage = 'Failed to connect to the server.';
    }

    return errorMessage;
}

function getFormData(form){
    const formData = new FormData(form);
    return Object.fromEntries(formData.entries());
}

async function getData(endpoint) {
    try {
        const response = await fetch(`${getApiBaseUrl()}${endpoint}`, {
            method: 'GET',
            headers: createHeaders(),
        });
        const responseData = await response.json();
        return {
            ok: response.ok,
            status: response.status,
            data: responseData
        };

    } catch (error) {
        const errorMessage = getErrorMessage(error);
        return {
            ok:false,
            status: 'error',
            message: errorMessage
        };
    }
}

async function postData(endpoint, data, baseUrl = getApiBaseUrl()) {
    
    let header = createHeaders();
    header['Content-Type'] = 'application/json';
    try {
        const response = await fetch(`${baseUrl}${endpoint}`, {
            method: 'POST',
            headers: header,
            body: JSON.stringify(data)
        });
        
        const responseData = await response.json();
        return {
            ok: response.ok,
            status: response.status,
            data: responseData
        };
        
    } catch (error) {
        const errorMessage = getErrorMessage(error);
        return {
            ok:false,
            status: 'error',
            message: errorMessage
        };
    }
}


async function patchData(endpoint, data) {
    let header = createHeaders();
    header['Content-Type'] = 'application/json';
    try {
        const response = await fetch(`${getApiBaseUrl()}${endpoint}`, {
            method: 'PATCH',
            headers: header,
            body: JSON.stringify(data)
        });

        const responseData = await response.json();
        return {
            ok: response.ok,
            status: response.status,
            data: responseData
        };

    } catch (error) {
        const errorMessage = getErrorMessage(error);
        return {
            ok:false,
            status: 'error',
            message: errorMessage
        };
    }
}

async function deleteData(endpoint) {
    try {
        const response = await fetch(`${getApiBaseUrl()}${endpoint}`, {
            method: 'DELETE',
            headers: createHeaders(),
        });
        let responseData = null;
        if (response.status !== 204) {
            responseData = await response.json();
        }
        return {
            ok: response.ok,
            status: response.status,
            data: responseData
        };

    } catch (error) {
        const errorMessage = getErrorMessage(error);
        return {
            ok:false,
            status: 'error',
            message: errorMessage
        };
    }
}

/*
 * Demo tab lifecycle:
 * Every page instance under /kanmind/ registers its own lease. The Handler
 * session cookie remains HttpOnly; only the CSRF token and lease UUID live
 * in this page's memory.
 */
(() => {
    const demoApiBase = '/permission-api/api/demo/';
    const heartbeatIntervalMs = 30000;
    let activeLease = null;

    function isKanMindDemoPath() {
        return window.location.pathname === '/kanmind'
            || window.location.pathname.startsWith('/kanmind/');
    }

    function createLeaseForm(lease) {
        return new URLSearchParams({
            lease_id: lease.id,
            csrfmiddlewaretoken: lease.csrfToken
        });
    }

    async function postLeaseAction(endpoint, lease, keepalive = false) {
        return fetch(`${demoApiBase}tabs/${endpoint}/`, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            keepalive,
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
            },
            body: createLeaseForm(lease)
        });
    }

    function closeLease(lease) {
        if (lease.closeSent || !lease.registered || !lease.csrfToken) {
            return;
        }

        lease.closeSent = true;
        const endpoint = `${demoApiBase}tabs/close/`;
        const body = createLeaseForm(lease);
        const queued = navigator.sendBeacon
            && navigator.sendBeacon(endpoint, body);

        if (!queued) {
            postLeaseAction('close', lease, true).catch(() => {});
        }
    }

    async function startLease(lease) {
        try {
            const csrfResponse = await fetch(`${demoApiBase}csrf/`, {
                method: 'GET',
                credentials: 'same-origin',
                cache: 'no-store'
            });

            if (!csrfResponse.ok || lease.departed) {
                return;
            }

            const csrfData = await csrfResponse.json();
            if (!csrfData.csrfToken || lease.departed) {
                return;
            }

            lease.csrfToken = csrfData.csrfToken;
            const registerResponse = await postLeaseAction('register', lease);

            if (!registerResponse.ok) {
                return;
            }

            lease.registered = true;
            if (lease.departed) {
                closeLease(lease);
                return;
            }

            lease.heartbeatTimer = window.setInterval(async () => {
                if (lease.departed || !lease.registered) {
                    return;
                }

                try {
                    const response = await postLeaseAction('heartbeat', lease);
                    if (response.status === 401 || response.status === 403
                        || response.status === 404 || response.status === 409) {
                        window.clearInterval(lease.heartbeatTimer);
                        lease.registered = false;
                    }
                } catch {
                    // Temporary network failures are handled by the next heartbeat.
                }
            }, heartbeatIntervalMs);
        } catch {
            // Demo lifecycle must never interfere with normal KanMind navigation.
        }
    }

    function handlePageShow() {
        if (!isKanMindDemoPath()) {
            return;
        }

        if (activeLease && !activeLease.departed) {
            return;
        }

        const lease = {
            id: crypto.randomUUID(),
            csrfToken: null,
            registered: false,
            closeSent: false,
            departed: false,
            heartbeatTimer: null
        };

        activeLease = lease;
        startLease(lease);
    }

    function handlePageHide() {
        if (!activeLease || activeLease.departed) {
            return;
        }

        const lease = activeLease;
        lease.departed = true;

        if (lease.heartbeatTimer) {
            window.clearInterval(lease.heartbeatTimer);
        }

        closeLease(lease);
    }

    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('pagehide', handlePageHide);
})();
