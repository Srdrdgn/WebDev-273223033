export class AppError extends Error {
  constructor(message, status, name = 'AppError') {
    super(message);
    this.name = name;
    this.status = status;
  }
}

export class ValidationError extends AppError {
  constructor(message) {
    super(message, 422, 'ValidationError');
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Sign in first') {
    super(message, 401, 'UnauthorizedError');
  }
}

export class NotOwnerError extends AppError {
  constructor(message = 'You do not have permission to modify this resource') {
    super(message, 403, 'NotOwnerError');
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, 404, 'NotFoundError');
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflict', name = 'ConflictError') {
    super(message, 409, name);
  }
}

export class GroupFullError extends ConflictError {
  constructor(message = 'This group is full') {
    super(message, 'GroupFullError');
  }
}

export class SessionConflictError extends ConflictError {
  constructor(message) {
    super(message, 'SessionConflictError');
  }
}
