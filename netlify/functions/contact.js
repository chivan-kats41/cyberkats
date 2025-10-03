/**
 * Netlify Function - Contact Form Handler
 * File: netlify/functions/contact.js
 * 
 * Setup Instructions:
 * 1. Create folder structure: netlify/functions/
 * 2. Place this file as: netlify/functions/contact.js
 * 3. Install dependencies: npm install nodemailer @sendgrid/mail
 * 4. Set environment variables in Netlify dashboard
 */

const nodemailer = require('nodemailer');

// Rate limiting using in-memory storage
const submissions = new Map();
const RATE_LIMIT = 3;
const RATE_WINDOW = 3600000; // 1 hour

// Clean old submissions periodically
setInterval(() => {
    const now = Date.now();
    for (const [email, timestamps] of submissions.entries()) {
        const recent = timestamps.filter(t => now - t < RATE_WINDOW);
        if (recent.length === 0) {
            submissions.delete(email);
        } else {
            submissions.set(email, recent);
        }
    }
}, 300000); // Clean every 5 minutes

exports.handler = async (event, context) => {
    // Only allow POST requests
    if (event.httpMethod !== 'POST') {
        return {
            statusCode: 405,
            body: JSON.stringify({ 
                success: false, 
                message: 'Method not allowed' 
            })
        };
    }

    try {
        // Parse request body
        const data = JSON.parse(event.body);
        
        // Validate required fields
        const errors = validateForm(data);
        if (errors.length > 0) {
            return {
                statusCode: 400,
                body: JSON.stringify({
                    success: false,
                    message: 'Validation errors',
                    errors: errors
                })
            };
        }

        // Rate limiting check
        const email = data.email.toLowerCase();
        const userSubmissions = submissions.get(email) || [];
        const now = Date.now();
        const recentSubmissions = userSubmissions.filter(t => now - t < RATE_WINDOW);
        
        if (recentSubmissions.length >= RATE_LIMIT) {
            return {
                statusCode: 429,
                body: JSON.stringify({
                    success: false,
                    message: 'Too many submissions. Please try again later.'
                })
            };
        }

        // Add new submission timestamp
        recentSubmissions.push(now);
        submissions.set(email, recentSubmissions);

        // Spam check (honeypot)
        if (data.website || data.url) {
            return {
                statusCode: 200,
                body: JSON.stringify({
                    success: true,
                    message: 'Message sent successfully!'
                })
            };
        }

        // Send email
        await sendEmail(data);

        // Send auto-reply
        await sendAutoReply(data);

        // Log to console (visible in Netlify Functions logs)
        console.log('Contact form submission:', {
            name: data.name,
            email: data.email,
            subject: data.subject,
            timestamp: new Date().toISOString()
        });

        return {
            statusCode: 200,
            headers: {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            body: JSON.stringify({
                success: true,
                message: 'Message sent successfully! We will get back to you soon.'
            })
        };

    } catch (error) {
        console.error('Contact form error:', error);
        
        return {
            statusCode: 500,
            body: JSON.stringify({
                success: false,
                message: 'An error occurred. Please try again later.'
            })
        };
    }
};

// Validation function
function validateForm(data) {
    const errors = [];
    
    if (!data.name || data.name.trim().length < 2) {
        errors.push('Name must be at least 2 characters long.');
    }
    
    if (!data.email || !isValidEmail(data.email)) {
        errors.push('Please provide a valid email address.');
    }
    
    if (!data.subject || data.subject.trim().length === 0) {
        errors.push('Please select a subject.');
    }
    
    if (!data.message || data.message.trim().length < 10) {
        errors.push('Message must be at least 10 characters long.');
    }
    
    return errors;
}

// Email validation
function isValidEmail(email) {
    const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return regex.test(email);
}

// Send email function
async function sendEmail(data) {
    // Configure email transporter
    const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: process.env.SMTP_PORT || 587,
        secure: false,
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS
        }
    });

    // Email HTML template
    const emailHTML = `
    <!DOCTYPE html>
    <html>
    <head>
        <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; background: #ffffff; }
            .header { 
                background: linear-gradient(135deg, #007bff 0%, #0056b3 100%);
                color: white; 
                padding: 30px 20px; 
                text-align: center; 
            }
            .content { background: #f8f9fa; padding: 30px 20px; }
            .field { 
                margin-bottom: 20px; 
                background: white;
                padding: 15px;
                border-radius: 5px;
                border-left: 4px solid #007bff;
            }
            .label { font-weight: bold; color: #007bff; display: block; margin-bottom: 5px; }
            .value { color: #333; }
            .message-box {
                background: white;
                padding: 20px;
                border-radius: 5px;
                border-left: 4px solid #007bff;
                white-space: pre-wrap;
            }
            .footer { 
                text-align: center; 
                padding: 20px; 
                background: #e9ecef;
                color: #666; 
                font-size: 12px; 
            }
        </style>
    </head>
    <body>
        <div class="container">
            <div class="header">
                <h2>📧 New Contact Form Submission</h2>
            </div>
            <div class="content">
                <div class="field">
                    <span class="label">👤 Name:</span>
                    <span class="value">${escapeHtml(data.name)}</span>
                </div>
                <div class="field">
                    <span class="label">📧 Email:</span>
                    <span class="value"><a href="mailto:${data.email}">${data.email}</a></span>
                </div>
                ${data.phone ? `
                <div class="field">
                    <span class="label">📱 Phone:</span>
                    <span class="value">${escapeHtml(data.phone)}</span>
                </div>
                ` : ''}
                <div class="field">
                    <span class="label">📋 Subject:</span>
                    <span class="value">${escapeHtml(data.subject)}</span>
                </div>
                <div class="field">
                    <span class="label">💬 Message:</span>
                    <div class="message-box">${escapeHtml(data.message)}</div>
                </div>
                <div class="field">
                    <span class="label">🕐 Submitted:</span>
                    <span class="value">${new Date().toLocaleString('en-US', { timeZone: 'Africa/Kampala' })} EAT</span>
                </div>
            </div>
            <div class="footer">
                <p>This email was sent from your Cyber Kats contact form.</p>
                <p>&copy; ${new Date().getFullYear()} Cyber Kats - Kampala, Uganda</p>
            </div>
        </div>
    </body>
    </html>
    `;

    // Send email
    await transporter.sendMail({
        from: `"${data.name}" <${process.env.SMTP_USER}>`,
        to: process.env.RECIPIENT_EMAIL,
        replyTo: data.email,
        subject: `New Contact: ${data.subject}`,
        html: emailHTML
    });
}

// Send auto-reply function
async function sendAutoReply(data) {
    const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: process.env.SMTP_PORT || 587,
        secure: false,
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS
        }
    });

    const autoReplyHTML = `
    <!DOCTYPE html>
    <html>
    <head>
        <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; }
            .header { 
                background: linear-gradient(135deg, #007bff 0%, #0056b3 100%);
                color: white; 
                padding: 30px 20px; 
                text-align: center; 
            }
            .content { padding: 30px 20px; background: #f8f9fa; }
            .footer {
                text-align: center;
                padding: 20px;
                background: #e9ecef;
                font-size: 12px;
                color: #666;
            }
        </style>
    </head>
    <body>
        <div class="container">
            <div class="header">
                <h2>✅ Thank You for Reaching Out!</h2>
            </div>
            <div class="content">
                <p>Dear ${escapeHtml(data.name)},</p>
                <p>Thank you for contacting <strong>Cyber Kats</strong> in Kampala, Uganda. We have received your message and our team will review it shortly.</p>
                <p>We typically respond to all inquiries within <strong>24 hours</strong> during business days (Mon-Fri, 9AM-6PM EAT).</p>
                <p>In the meantime, feel free to:</p>
                <ul>
                    <li>Explore our services</li>
                    <li>Check out our portfolio</li>
                    <li>Read our latest blog posts</li>
                </ul>
                <p>If your matter is urgent, you can reach us at:</p>
                <p>📞 +256 XXX XXX XXX<br>
                📧 info@cyberkats.com</p>
                <p>Best regards,<br><strong>The Cyber Kats Team</strong><br>Kampala, Uganda</p>
            </div>
            <div class="footer">
                <p>&copy; ${new Date().getFullYear()} Cyber Kats. All rights reserved.</p>
            </div>
        </div>
    </body>
    </html>
    `;

    await transporter.sendMail({
        from: `"Cyber Kats" <${process.env.SMTP_USER}>`,
        to: data.email,
        subject: 'Thank you for contacting Cyber Kats',
        html: autoReplyHTML
    });
}

// Escape HTML to prevent XSS
function escapeHtml(text) {
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, m => map[m]);
}