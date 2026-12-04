import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import nodemailer from 'nodemailer';

@Injectable()
export class EmailService {
  private transporter() {
    const host = process.env.SMTP_HOST;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASSWORD;
    const from = process.env.SMTP_FROM;
    if (!host || !user || !pass || !from) throw new ServiceUnavailableException('Email delivery is not configured');
    return { client: nodemailer.createTransport({ host, port: Number(process.env.SMTP_PORT ?? 587), secure: process.env.SMTP_SECURE === 'true', auth: { user, pass } }), from };
  }

  async sendInvitation(email: string, token: string) {
    const { client, from } = this.transporter();
    const url = new URL('/accept-invitation', process.env.WEB_ORIGIN?.split(',')[0] ?? 'http://localhost:3000');
    url.searchParams.set('token', token);
    try { await client.sendMail({ from, to: email, subject: 'You have been invited to Workplace', text: `Accept your invitation: ${url.toString()}\nThis link expires in 7 days.` }); }
    catch { throw new ServiceUnavailableException('Invitation email could not be sent'); }
  }

  async sendPasswordReset(email: string, token: string) {
    const { client, from } = this.transporter();
    const url = new URL('/reset-password', process.env.WEB_ORIGIN?.split(',')[0] ?? 'http://localhost:3000');
    url.searchParams.set('token', token);
    try { await client.sendMail({ from, to: email, subject: 'Reset your Workplace password', text: `Reset your password: ${url.toString()}\nThis link expires in 30 minutes. If you did not request this, ignore this email.` }); }
    catch { throw new ServiceUnavailableException('Password reset email could not be sent'); }
  }
}
